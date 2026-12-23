# CBSUA's FMIS requests against ATLAS Finance

> **Has means ATLAS does it; it does not mean ready to go live.** The first council's gates (storage, separation of duties, F1–F9) are still open. Council review applied 2026-11-30 (`../../2026-11-cbsua-matrix-review/README.md`).

**Source:** the FMIS tab of CBSUA's punch list from the October 15, 2026 executive meeting, items
PL-01 to PL-120. The items are end users' comments on demos of the systems the university uses today,
which come from another vendor. IDs are as in that tab. (The cross-system tab has its own PL-01.)

**What was checked:** the ATLAS code as it stands. That means `server/finance.js`,
`finance-budget.js`, `finance-supply.js`, `finance-cash.js` and `hris-finance.js`; `shared/finance.js`,
`numbering.js`, `settings-catalog.js` and `roles.js`; `server/config.js`; the screens in
`public/js/finance/` (forms in `views/print.js`); `docs/FINANCE-PLAN.md`, `docs/finance/*`, the five
Finance guides and the README. Checked again on 2026-11-29, after the November builds: the fees and free
higher education build (`server/fees.js`, `public/js/fees/schedules.js`, `public/js/finance/views/orders.js`)
and Document circulation (`server/forms.js`). Checked again on 2026-12-16, after the builds that finished the Missing rows
(`server/finance-planning.js`, `finance-rfq.js`, `finance-cash-reports.js`, `finance-routing.js`, `finance-statements.js`
and `finance-semi.js`, with their screens), and again after the fixes from the code review of the same day (the rows' texts
say "since the fixes of 2026-12-16"). Checked again on 2026-12-18, after the dashboard rework of 2026-12-17: no status changed; PL-59 says what the reworked dashboard shows, and PL-08's pending fixes are still pending. Paths below are relative to `lms/`.

**Forms (owner decision 2026-11-29):** as in the ERP, every form people fill is uploaded by the CBSUA
admin (or the Chief Accountant, who keeps Finance's forms) under Finance → System → Document circulation,
and users download it under Finance → Forms & downloads. ATLAS builds no document templates for now; the
rows that asked only for a form (PL-34, PL-35, PL-112) are Configurable on that basis. The forms ATLAS
already prints from its records (ORS/BURS, DV, JEV, PR, PO, IAR and the rest) keep printing from ATLAS.

**How to read it:**
- *Has*: ATLAS does what is asked today.
- *Configurable*: an administrator can already set it.
- *Partly*: some of it is there.
- *Missing*: not built.
- *Not ATLAS*: a bug or bad data in the other vendor's system; the row says whether ATLAS has the
  matching safeguard.

**Effort** includes tests and the guide updates the repository requires (the same scale in the three
matrix files and the workbook):
- **S**: up to 3 days.
- **M**: 1–3 weeks.
- **L**: more than 3 weeks.
- A dash means nothing needs to be built; an estimate in brackets ("— (later: S)") is for a later build
  the owner deferred.

**What this does not change:** the earlier council's verdict on Finance stands
(`../../2026-11-cbsua-modules/README.md`). Finance is "not yet" until three things are done:
- the rollback snapshot is replaced;
- administrators lose their transactional powers;
- the FINANCE-PLAN §5 items are confirmed.

Then it starts as a Fund 05 pilot. Nothing in this matrix should be built before the storage move.

**Condition unmet (2026-11-29 council):** fees, orders of payment, holds and recruitment were built on the JSON
store (`db.json`) before the storage move. The Finance rollback (`server/api.js:1311`) restores only the `fin*`
collections, so a receipt step that fails after the O.R. can leave an order of payment marked paid. The storage gate
is still open.

## The matrix

| ID | Area | Request | ATLAS today | Where | To meet it | Effort |
|---|---|---|---|---|---|---|
| PL-01 | Accounts | Set up the chart of accounts, opening entries and beginning balances, and validate the trial balance | Has | `shared/finance.js` (235-account Revised Chart); Journal entries; Trial balance; Statement of Financial Position checks that it balances | Nothing required. A per-fund CSV import of the opening trial balance would speed up go-live | — (go-live: S) |
| PL-02 | Accounts | Finance settingss for tax codes, bank accounts, fund categories and access rights | Configurable | Finance settings → Taxes & rules, Banks & fees, Funds & offices, Users (`PUT /api/finance/settings`); Admin → Roles & permissions | Already set by an admin. Funds under each cluster: see theme 4 | — |
| PL-03 | Budget | Link approved budget object codes to the BUS and to transactions that are not procurement | Partly | `finance-budget.js` `obligationFields`: each ORS/BURS line is charged to an allotment (fund, PAP, class) with an object code of that class; an ORS can be made without a PO. Plan vs budget (PL-04, 2026-12-16) breaks each office's plan, requests and obligations down by object code, with no budget beside them | Optional line-item budget: allotments broken down by UACS object code, with Box B checking the object code's balance when the school turns it on | M |
| PL-04 | Budget | Bring the APP/PPMP into budget realignment and tracking | Has (2026-12-16) | **Plan vs budget** and **Realignments** (2026-12-16; `server/finance-planning.js`, `public/js/finance/views/planning.js`). Finance → Plan vs budget shows, per fund cluster, office and allotment class (one table per fund cluster since the fixes of 2026-12-16, so a line paid from one fund is never set against another fund's money), the PPMP (Planned), the office's allocation, plan over allocation, purchase requests, obligations and allocation left, with a breakdown by object code; Print and CSV (`GET /api/finance/planning/budget`). Finance → Realignments records a move between appropriations or allotments as its own document (number, date, from and to, amount, reason, authority), approved by the approving officer, never the preparer, within one fund and year (`/api/finance/realignments`); each line keeps its original amount. An appropriation's amount is no longer edited once it is in use: a realignment is needed. Since the fixes of 2026-12-16 the approval a realignment needs follows its type (`REALIGNMENT_RULES` in `server/finance-planning.js`, shown as its **Type**): a fund 01 (GAA) appropriation is not realigned; a fund 01 allotment moved to another class or PAP, or into or out of PS, needs the DBM approval's reference and date; a realignment in any other fund needs a Board of Regents resolution; within one class and PAP of fund 01 (not PS), the school's own authority. The approval must be dated on or before the realignment and is checked again at approval; the PPMP, APP and realignment history stays on the document. Guides: Budget Officer → Compare the offices' plans with their budget, Realign the budget; Approving officer → Approve a realignment | Nothing required. The object-code breakdown has no budget column, as ATLAS keeps no budget per object code (PL-03). The realignment rules are ATLAS's reading of the DBM budget execution rules, to confirm against the current circular; an augmentation from savings is not recorded (question 9) | — |
| PL-05 | Procurement | Full pipeline: PR → RFQ → Abstract → Resolution → PO → Inspection → Receipt | Partly | `finance-supply.js`, `finance-rfq.js`: PR → **RFQ** (2026-12-16, PL-29) → quotations → **abstract of quotations** as its own document (per item or per lot; the lowest calculated responsive quotation; above ABC, late or not responsive flagged; ties broken by the BAC; printed with the BAC's signature lines; `POST /api/finance/rfqs/:id/abstract`) → award approved by the approving officer, never the preparer (`/api/finance/abstracts/:id/award`) → PO from the award at the awarded prices → ORS → IAR (stock, property, payable). A PO can still be made from a PR without an RFQ (optional abstract inside the PO). Since the fixes of 2026-12-16: an RFQ, or a PO made without one, uses the mode its APP line gives unless a change of mode (BAC resolution and date) is recorded; RFQs and POs of one plan line by one mode are added up against that mode's ceiling, so a purchase cannot be split to stay under it; quotations have a time received, and one received on the deadline day after the deadline's time is late; nobody who prepared the RFQ or the abstract, or recorded or changed a quotation, approves the award | Add the BAC resolution and the notice of award before the PO, and make the stages a route per mode of procurement (theme 7), per RA 12009 and its IRR. The award uses the approving officer's permission: there is no BAC role | M |
| PL-06 | Disbursement | Make the voucher, check and entry from the ORS | Has | `finance-cash.js` `dvFields` (charges to ORS lines), `payDv` (JEV in CKDJ or CDJ). Since the fixes of 2026-12-16 a payment for a delivery is charged to that delivery's object code line, less what earlier vouchers already charged it; any remainder falls on the obligation's lines in order | Nothing to build | — |
| PL-07 | Integration | JEVs generated automatically from HRIS payroll runs | Has | `server/hris-finance.js`: a finalized run makes the ORS/BURS, then the payroll DV (its JEV is posted on payment), then the remittance DVs. Asking again for a run's voucher links the one already made instead of making a second (2026-12-16). Fixes pending in how payroll deductions are remitted and carried: fund 01's BIR share is paid by ADA instead of by TRA; job-order and contract-of-service taxes are booked as compensation tax; payroll payables are kept on the payroll card's subsidiary ledger instead of each agency's | Nothing to build as asked; the fixes pending above; see PL-104 for the review screen | — |
| PL-08 | Budget control | Real-time tracking, alerts and hard limits on each office's budget | Partly | Box B refuses anything over the allotment's balance (`/obligations/:id/obligate`) and, once the allotment is distributed to the offices, over the requesting office's balance (PL-12, 2026-12-16); dashboard shows use by class; Plan vs budget (PL-04) shows each office's plan beside its allocation and obligations. Since 2026-12-23 Box B refuses a date in a closed month or in the future, an obligation is not increased from a lapsed allotment, and a check cancelled later leaves the closed months' reports as they were. Fix pending: an obligation can be reduced below a delivery already accepted | Alert thresholds (e.g. 80%, 95%) per office and allotment, sent through the bell (`server/notifications.js`) | S |
| PL-09 | Approval | Multi-stage approval of PRs, POs and DVs before the obligation is final | Partly | PR approved by the approving officer, never the requester; PO approved only after its ORS is obligated; DV Boxes A–E with separation of duties. Since 2026-12-16 a routing log records when each office receives and forwards a document (PL-55); it records, it does not approve | Configurable approval steps per document type (e.g. head of office → VP → President, by amount), added in front of the fixed legal boxes (theme 7) | L |
| PL-10 | Numbering | Dynamic series and formats for BUR/ORS, with allocation across several funds | Partly | Finance settings → Signatories → Document numbering (`DEFAULT_NUMBERING.ors`; tokens {F} {YYYY} {MM} {N4}); one fund per ORS | Separate `ors` and `burs` series, a reset period (theme 1), and a request charged to several funds split into one ORS/BURS per fund | M |
| PL-11 | Fund setup | Fee types under each kind of fund | Configurable | Finance settings → Banks & fees: each fee has a fund, a revenue account and a default amount | Already set by an admin. Grouping the list by fund and adding a fee category lookup would help | S |
| PL-12 | Budget allocation | Distribute the budget to each office | Has | **Budget by office** (2026-12-16): Finance → Budget & allotments → **By office** allocates each allotment to the offices (the Finance settings's responsibility centers), moves an office's unused balance to another office or back, and keeps every allocation and move with who recorded it (`finAllocations`, `POST /api/finance/allocations`). The shares never exceed the allotment. Once an allotment is distributed, Box B and a positive adjustment also check the requesting office's balance and refuse beyond it; the request must name its office (`checkOffice` in `finance-budget.js`). The ORS shows the office's allocation, and the allotment list on a new request shows the office's balance. Since the fixes of 2026-12-16 an allocation cannot be dated in the future, an office's first allocation must cover what it obligated before it had one, and the form shows what is free to allocate. Budget Officer guide → Distribute an allotment to the offices | Nothing as asked. Not built: linking users to their office (so an office sees only its own share) and the office hierarchy (PL-19); alerts at 80% or 95% are PL-08 | — |
| PL-13 | Budget reports | Include the Fund/Resource Allocation (FRA) | Partly | **FRA** (2026-12-16): Finance → Budget reports → **FRA**: each office's allocation of the year's allotments by fund, PAP and class, its obligations, balance and share used, with office totals, the part not allocated and a summary by class; Print (Prepared by: Budget Officer; Approved by: head of agency) and CSV (`GET /api/finance/budget/fra`). Budget Officer guide → Prepare the budget reports | Match the layout, columns and signatories to CBSUA's sample FRA (asked for; not yet received) | S |
| PL-14 | Budget reports | BFARs: FAR No. 1, 1-A, 2 and 2-A | Partly | Budget reports: SAAODB (FAR No. 1), RAOD, FAR No. 3, SCBAA (`finance-budget.js`) | FAR 1-A (by object of expenditure), FAR 2 and 2-A (off-budget funds: IGF, BRF), from the same data, with Excel export in DBM's layout | M |
| PL-15 | Obligation | One ORS/BURS covering payroll, several PAPs and several UACS codes | Partly (2026-11-30) | Each ORS line has its own allotment (so its own PAP) and object code. The payroll ORS from `hris-finance.js` uses one fund per run (`:172`) and one allotment per expense class (`:174`), so a payroll across several PAPs or plantilla funds is not split | Split the payroll ORS by the plantilla item's fund and PAP: the build is HRIS PL-045 | (in HRIS PL-045) |
| PL-16 | Budget setup | Remove the Tier and Quantity fields | Has | The appropriation and allotment forms (`views/budget.js`) have no tier or quantity fields | Nothing to build | — |
| PL-17 | Budget setup | Monthly fields default to zero | Not ATLAS | A habit of the other vendor's entry screen. ATLAS has no monthly breakdown (no monthly disbursement or cash program); the real need is that program (PL-12, PL-13) (council 2026-12-09: Missing → Not ATLAS) | If a monthly program is added, blanks count as 0 and the months must add up to the allotment | S after a monthly disbursement program (BED 3, M) |
| PL-18 | Numbering | Separate transaction numbers per fund | Partly | {F} runs a separate serial per fund for JEV, ORS/BURS, DV, RCD and LDDAP (`fx.nextNo`). PR, PO, IAR, RIS and property numbers are not given the fund, so {F} prints blank in them | Pass the fund to every `nextNo` call, so the admin can put {F} in any series | S |
| PL-19 | BUS | The BUS should use the Division, not default to the Unit/Office | Partly | Offices are one flat list (`settings.offices`); the ORS office is optional and not defaulted | Office hierarchy (division → unit) and a setting for which level each document asks for and prints | S |
| PL-20 | Obligation | Separate serial numbers for BURS and ORS | Partly | One `ors` format for both. With {F}, ORS (fund 01) and BURS (the other funds) never share a serial; without {F} they do | Add a separate `burs` numbering key, defaulting to the same format | S |
| PL-21 | Budget | Fix the spelling of "Operations" | Not ATLAS | A label in the vendor's system; ATLAS has no "Internal Operation Budget" screen | Nothing to build | — |
| PL-22 | PPMP | PPMP in Indicative, Amended and Supplemental versions | Has (2026-12-16) | Finance → **PPMP** (2026-12-16; `server/finance-planning.js`, `views/planning.js`; `/api/finance/ppmps`): one PPMP per office and fiscal year, with lines (item, unit, quantity, estimated cost, mode, quarter, fund, object code). Versions Indicative, Final, Amended and Supplemental (`PPMP-{fy}-{office}-v{n}`): draft, submitted, approved by the approving officer (never the preparer), returned or cancelled with a reason. An approved plan is never edited: **Amend** starts a new version that replaces it once approved. One current plan per office and year; every version, what changed and the history are kept; it prints with signature lines. Employees reach it from their own Finance menu. Since the fixes of 2026-12-16: an employee sees only the PPMPs they prepared, changed or submitted (the finance offices see all); nobody who prepared, changed or submitted a version approves it; every line needs a mode of procurement from the list (no silent default); quantities take up to 4 decimals, counted exactly; the history stays on the document. Guides: Employee → Prepare your office's PPMP, Change an approved PPMP; Approving officer → Approve or return a PPMP | Nothing required. Match the print to CBSUA's PPMP template once received (question 9). Any employee can still start a new version of any office's PPMP until users are linked to offices | — |
| PL-23 | PPMP | The "Checked by" signatory is fixed to one person; it should be the current Procurement Officer | Partly | Signatories are role keys with a typed name (Finance settings → Signatories); since 2026-12-16 the BAC Chairperson, Vice-Chairperson and members are keys too (they sign the RFQ and the abstract). There is no Procurement Officer key; the PPMP prints Prepared by and Approved by, with no Checked by line. Documents keep who actually signed | Signatory slots resolved when printed to whoever holds the role, then frozen on the document once it is signed (theme 2) | S |
| PL-24 | APP | APP in Indicative, Amended and Supplemental versions | Has (2026-12-16) | Finance → **Annual procurement plan** (2026-12-16; `/api/finance/apps`): versions Indicative, Final, Amended and Supplemental (`APP-{fy}-v{n}`), each kept with what changed; approved by the approving officer, never anyone who consolidated it, including a later re-consolidation (since the fixes of 2026-12-16); Print and CSV, with totals by mode and by quarter. The APP is read by the finance offices only (`finance.view`, 2026-12-16). Guides: Supply officer → Consolidate the Annual Procurement Plan (APP); Approving officer → Approve the Annual Procurement Plan | Nothing required. Match the print to CBSUA's APP template, and say whether ATLAS must produce the APP-CSE for PS-DBM (question 9) | — |
| PL-25 | APP | Simpler APP updating | Has (2026-12-16) | The APP is consolidated from the offices' current approved PPMPs, never typed (**Consolidate the APP**, 2026-12-16). Each line keeps its reference (`APP-{fy}-NNNN`) across versions. An approved PPMP amendment flags the APP for an amendment (a notice, a sidebar badge and a note to the supply office); **Consolidate an amendment** makes the new version, and approval is refused if the PPMPs changed since (**Consolidate again**). Guide: Supply officer → Amend the APP after a PPMP changes | Nothing required | — |
| PL-26 | APP | CSE prices updated every year | Has (2026-12-16) | Finance → **CSE price list** (2026-12-16; `/api/finance/price-list`): one list per year (item code, description, unit, price, source), kept by the supply office and read by every employee. Items are switched off, never deleted; **Start next year from this list**; **Load a CSV file** in two steps: check (new, changed, lines with errors), then load (`shared/csv.js`; 600 KB and 5,000 rows at most). The price is the default unit cost of a PPMP line, and so of the PR line; a price change does not alter approved plans. Guides: Supply officer → Keep the CSE price list, Load the price list from a file | Nothing required. Confirm the layout of the PS-DBM file and who may change a price mid-year (question 9) | — |
| PL-27 | PR | A PR can be created without an APP | Has (owner decision 3) | Every submitted PR cites its APP line, and since 2026-12-16 the **APP reference** is filled in from the APP lines of the PPMP lines the PR uses (`APP-{fy}-NNNN`), not typed. A typed reference is accepted only while the year has no approved APP in ATLAS. A PO made without a PR must cite a real APP line once an APP exists (`finance-supply.js` `needAppRef`). There is no switch to turn it off. It prints on the PR and the PO. Guides: Supply officer, Approving officer, Employee | Nothing required | — |
| PL-28 | PR | A PR can be created once a PPMP exists | Has (2026-12-16) | The purchase request form loads the office's current approved PPMP (`GET /api/finance/ppmps/current`), and each PR line is picked from a PPMP line, showing what is left; the description, unit and cost come from the plan (2026-12-16; `views/inventory.js`, also **Purchase request** on an approved PPMP). Guide: Employee → Request supplies or a purchase | Nothing required | — |
| PL-29 | RFQ | Supplier name not required on the RFQ | Has (2026-12-16) | Finance → Inventory → **Quotations (RFQ)**, or **Prepare RFQ** on an approved PR (2026-12-16; `server/finance-rfq.js`, `/api/finance/rfqs`): an RFQ for all or some of the PR's lines, with the ABC per item, deadline, mode (the RA 12009 modes other than bidding, with the SVP and Direct Acquisition ceilings), place, terms, price validity and PhilGEPS reference. The printed RFQ names no supplier: blanks for the company, TIN and prices; signed by the BAC Chairperson (or the supply officer); frozen once issued. Where it was sent is recorded (a wrong entry struck out with a reason); fewer than three suppliers is warned; a quotation is taken only from a supplier it was sent to, or one who answered a recorded posting. Since the fixes of 2026-12-16: the mode must be the APP line's unless a change of mode is recorded (PL-05); an SVP RFQ whose ABC is above the PhilGEPS posting threshold (Finance settings → Taxes & rules, ₱50,000 by default) cannot be issued without its posting reference; each quotation has its time received. Guide: Supply officer → Issue a request for quotation (RFQ) | Nothing required. One RFQ for every supplier (as built) or a copy per supplier, and the posting threshold (the old RA 9184 figure, to confirm against the RA 12009 IRR), are question 10 | — |
| PL-30 | PO | Supplier name should be blank | Partly | The PO form starts with no supplier, but saving needs one (`fx.card(body.supplierId)`). Since 2026-12-16 the RFQ goes to suppliers with no name on it (PL-29), and a PO made from an awarded abstract takes the supplier from the award | Ask what is meant: blank on the printed form, or a draft PO before the award? A draft can be allowed without a supplier, but an approved PO must name one | S |
| PL-31 | Check register | Check number and net amount generated automatically | Partly | Net is computed (gross − taxes − deductions). The check number is typed at payment and checked for duplicates (`/dvs/:id/pay`) | Check booklets per bank account as accountable forms, like O.R. booklets: the next number offered automatically, spoiled numbers kept | M |
| PL-32 | Releasing | Do not require an ID attachment for releasing | Has | Box E records who received, the date and the O.R. no.; no ID asked (`/dvs/:id/receipt`) | Nothing to build | — |
| PL-33 | Check register | Statuses: Preparation, Approval, Releasing, Cancelled | Partly | DV statuses are Draft, Certified, Approved, Paid, Cancelled (`DV_STATUS`); release is Box E | A check record with its own status list: labels the school sets, mapped to fixed internal states (theme 5) | M |
| PL-34 | Cancelled checks | Revise the format to the sample | Partly (2026-11-30) | CBSUA asked for a cancelled-checks **report** in its format; there is none on its own. Voided checks stay on the DV (`d.voided`): Finance → Disbursement vouchers → the DV → **Void payment**. Since 2026-12-16 the Report of Checks Issued (PL-36) shows a voided check as *CANCELLED* with the reason, and the ACIC advises a check cancelled after it was advised. The Request and Notice of Check Cancellation (T-22, already listed in Document circulation) are PL-35's form, not this report | A Cancelled checks report to CBSUA's sample (theme 3), in the cash reports with the RCI and the unreleased checks report | S |
| PL-35 | Cancelled checks | Add "Request for Check Cancellation" and "Notice of Check Cancellation" | Configurable (2026-11-29, Document circulation) | Finance → System → Document circulation (**Upload the file** on the T-22 row, already listed) and Finance → Forms & downloads (download) for the Request and the Notice of Check Cancellation (CBSUA-T-22). Voiding a check is one step by the accountant, with a required reason (`POST /api/finance/dvs/:id/void-payment`). The void is one step by the accountant: there is no cashier request, so no separation of duties yet. | Owner decision 2026-11-29: as in the ERP, the CBSUA admin uploads this form in Document circulation (the document catalog) and users download it from Forms & downloads and print it; ATLAS builds no template for it for now. Later, if wanted: two steps on the check (the cashier requests, the accountant approves, the notice prints) as statuses (themes 5 and 7). | — (later: M) |
| PL-36 | Issued checks | Report daily, monthly and yearly | Has (2026-12-16) | Finance → Disbursement → **Cash reports → Checks issued (RCI)** (2026-12-16; `server/finance-cash-reports.js`, `views/cash-reports.js`; `GET /api/finance/cash-reports/rci`): per bank account and its fund, for a month, a day, a year or from–to. Each line has the date, check no., DV no., ORS/BURS no., office, payee, object code, nature of payment and amount; a voided check shows *CANCELLED* with the reason, at 0.00; a recapitulation by object code follows. **Certify** keeps the copy as signed: if the books change later, a new version needs a reason and the old one stays on file, marked Replaced. Since the fixes of 2026-12-16 a certified report's period is closed: a payment, voided check, LDDAP-ADA, tax remittance or receipt dated inside it is refused, to be dated after the period; the certification date is the date in the Philippines. Print (Appendix 35), CSV and Excel (.xlsx from `server/xlsx.js`, no added dependency). Guide: Cashier → Report the checks and ADAs issued | Nothing required. Confirm the layout against CBSUA's sample RCI, and whether it is prepared daily or monthly (question 2) | — |
| PL-37 | Issued checks | Signatory is the immediate head of office | Has (2026-12-16) | The head of office signs **Noted by** beside the certifying officer, never in that officer's place, on the RCI, the Report of ADA Issued and the monthly RAAF (2026-12-16). The office is picked in Finance settings → Signatories → "Noted by" on the cashier's reports (`notedByOffice`); the head's name comes from Funds & offices. Names and titles are frozen when the report is certified. Certifying is refused when the office has no head, or when the head is the one certifying (owner decision 2026-12-12) | Nothing required. Which office's head notes the reports is question 4 | — |
| PL-38 | Issued checks | Report numbers as Year/Month/Series, starting at 001 and reset each year | Partly | The tokens exist, but any {MM} makes a series restart every month (the `fx.nextNo` key). Of the reports, only the ACIC is numbered (`{YYYY}-{MM}-{N4}`, 2026-12-16) | A reset period separate from the format (never, yearly, monthly), so `{YYYY}-{MM}-{N3}` can run all year; numbering for the other reports as well as documents (theme 1) | S |
| PL-39 | Issued ADA | Report daily, monthly and yearly | Has (2026-12-16) | Cash reports → **ADA issued** (2026-12-16; `GET /api/finance/cash-reports/radai`): the payments made through LDDAP-ADA, per bank account debited, for a month, a day, a year or from–to; certified with "Noted by" (PL-41) and kept as signed, its period then closed (as PL-36); Print, CSV and Excel. The LDDAP-ADA lists per fund remain. Guide: Cashier → Report the checks and ADAs issued | Nothing required. The print names no appendix number yet: confirm the layout against CBSUA's sample (question 2) | — |
| PL-40 | Issued ADA | Default series as Year/Month/Series, reset to 001 each year | Partly | Same as PL-38 | Same as PL-38 | (in PL-38) |
| PL-41 | Issued ADA | Signatory is the immediate head of office | Has (2026-12-16) | As PL-37, on the Report of ADA Issued (Cash reports → ADA issued) | As PL-37 | — |
| PL-42 | ADA preparation | No ADA preparation for Funds 161 and 164 (mode of payment) | Partly | The ADA mode works in any fund cluster in use, with one LDDAP-ADA per cluster. But funds are only the seven fixed GAM clusters (`FUND_CLUSTERS`), so CBSUA's 161/164 have no place | Funds under each cluster: code (e.g. 161, 164), name, campus, bank account and allowed modes of payment (theme 4) | M |
| PL-43 | ADA preparation | ADA status should only be "Preparation" | Partly | ADA vouchers go Draft → Certified → Approved → Paid on an LDDAP | Ask what "Preparation" covers. Then set the status labels per document (theme 5) | S |
| PL-44 | Checks on hand | Retitle as "Monthly Report of Accountability for Accountable Forms (RAAF)" | Partly | **Cash reports → Accountable forms (RAAF)** (2026-12-16, Appendix 67; also the **Monthly RAAF** link on Accountable forms): per collector and month, the beginning, received, issued and ending stock with serial numbers per booklet, certified with "Noted by"; since the fixes of 2026-12-16 a receipt or booklet dated inside a certified period is refused (as PL-36). It covers O.R. booklets only: checks are not accountable forms in ATLAS | Check booklets per bank account as accountable forms (PL-31), so checks on hand join the RAAF by fund and month | M |
| PL-45 | Checks on hand | Generate it monthly | Partly | The monthly RAAF (2026-12-16) picks the month and shows the beginning, received, issued and ending stock per booklet, for O.R. booklets. Checks on hand are not in it (PL-44) | The same monthly report for checks once they are accountable forms (PL-44) | (in PL-44) |
| PL-46 | Checks on hand | Signatory is the immediate head of office | Has (2026-12-16) | As PL-37, on the monthly RAAF (Cash reports → Accountable forms (RAAF)). The RAAF covers O.R. booklets only (PL-44) | As PL-37 | — |
| PL-47 | ACIC | Remove the ACIC No. | Has (2026-12-16) | Cash reports → **ACIC** (2026-12-16; `/api/finance/cash-reports/acic`), per MDS bank account, for a day or from–to: the ACIC no. from its own series (`{YYYY}-{MM}-{N4}`, never reused), the NCA no., the object code column and the bank's Received by, Verified by and Posted by lines are filled in. A check is never advised twice; one cancelled after it was advised comes back as cancelled. Since the fixes of 2026-12-16 the day's ACIC is issued after the day's last check (a check dated a day whose ACIC is issued is refused), and its counts of checks are numbers in the Excel file. **Layout of the ACIC** has one locked switch per field: a field is left off only after the Chief Accountant records both the COA auditor's and the bank's written agreement (reference, date and who), checked on the server and kept in the audit log (`/api/finance/acic/agreements`, `PUT /api/finance/acic/layout`). Withdrawing an agreement prints the field again. Guides: Cashier → Advise the bank of checks issued (ACIC); Accountant → Leave a field off the ACIC | Nothing to build. To drop the ACIC No., the COA auditor and the bank agree in writing and the Chief Accountant records it (question 2) | — |
| PL-48 | ACIC | Remove the allocation number | Has (2026-12-16) | The allocation (NCA) no. is a switch on **Layout of the ACIC** (Cash reports → ACIC), locked until the Chief Accountant records both the COA auditor's and the bank's written agreement (as PL-47) | As PL-47 | — |
| PL-49 | ACIC | Remove "Received by", "Verified by" and "Posted by" | Has (2026-12-16) | Each of the bank's Received by, Verified by and Posted by lines is a switch on **Layout of the ACIC** (Cash reports → ACIC), locked until the Chief Accountant records both the COA auditor's and the bank's written agreement (as PL-47) | As PL-47 | — |
| PL-50 | ACIC | Remove the object code column | Has (2026-12-16) | The object code column is a switch on **Layout of the ACIC** (Cash reports → ACIC), locked until the Chief Accountant records both the COA auditor's and the bank's written agreement (as PL-47) | As PL-47 | — |
| PL-51 | ACIC | Applies only to DBP bank accounts | Has (2026-12-16) | Finance settings → Banks & fees has a **Type** for each bank account: *MDS sub-account* or *Commercial or other* (2026-12-16). An MDS account must post to a Cash–MDS ledger account (the server checks it), and only MDS accounts are on the ACIC tab. An account set up before this counts as MDS when its ledger account is an MDS one. Since the fixes of 2026-12-16 an account already used (payments, cash reports or posted entries) keeps its ledger account, fund and type; its name and number can still be corrected | Nothing required. Confirm the ACIC is limited to the government servicing bank's accounts (question 2) | — |
| PL-52 | Disbursed checks | Rename as "Unreleased Checks" | Has | **Unreleased checks** (2026-12-09): the checks paid but not yet received by the payee (no Box E receipt) as of a date, with the days out and the ones over six months marked stale; per-fund totals and CSV (`GET /api/finance/unreleased-checks`). Print on this screen is being fixed: use CSV, or the browser's print (Ctrl+P), meanwhile. Cashier guide → List the checks not yet released | Nothing | — |
| PL-53 | Unreleased checks | Generate it yearly | Has | The same screen picks the year the checks were issued (or all years) and the as-of date, e.g. 31 December, for the yearly report (2026-12-09), as CSV, or the browser's print (Ctrl+P) until the Print button is fixed. A fix pending: a check voided after the as-of date drops out of the report, so run the yearly report before voiding that year's stale checks | Nothing as asked; the fix pending keeps a check voided later in an earlier as-of report | — |
| PL-54 | Report of Disbursement | Monthly Report of Disbursement for Fund 101/GAA | Has (2026-12-16) | Cash reports → **Disbursements (FAR 4)** (2026-12-16; `GET /api/finance/cash-reports/far4`), per fund and month: disbursements by allotment class (PS, MOOE, FE, CO, Others) and by MDS check, commercial check, ADA and cash. Since the fixes of 2026-12-16 each payment is counted once: a voucher at its net amount; taxes withheld when they are remitted (the Tax Remittance Advice column, or the commercial bank column for a bank-mode fund), on the row of the vouchers they came from; the cash advance to the special disbursing officer instead of the vouchers paid from it; obligations from earlier years on their own row (prior years' obligations, accounts payable). One total, and whether it agrees with the credits to the cash ledgers (or the difference). For fund 01: the NCA received for the month and the year to date, the amount paid through MDS in the year and the NCA not yet used. Certified by the Chief Accountant and approved by the head of agency, kept as signed, its period then closed (as PL-36); Print, CSV and Excel. Guide: Accountant → Prepare the Monthly Report of Disbursements (FAR No. 4) | Nothing required. Confirm the layout against CBSUA's sample and the annex, and whether "Noted by" goes on it too (question 2) | — |
| PL-55 | Cashier receiving | Record the date and time the Cashier's Office receives documents | Has (2026-12-16) | A **routing log** on the PR, PO, IAR, ORS/BURS, DV and liquidation report (2026-12-16; `server/finance-routing.js`, `views/routing.js`): each office chooses **Received** and **Forward…** (or **File**), recorded with the server's date and time, the person and a remark (`/api/finance/folder/:kind/:id/receive`, `/forward`, `/file`); the receiving office is notified. Finance → **Document tracking** (`GET /api/finance/tracking`) shows where each document is, the time with each office, a *Too long* flag after a set number of days (3 by default, calendar days), filters and CSV; its **Waiting for your office to receive** list has a one-click **Received at the Cashier's Office**, counted in the sidebar. The DV print carries a routing slip under Box E. Since the fixes of 2026-12-16 **Received** is accepted only at the office the document was forwarded to (or anywhere for its first entry); at a responsibility center it is recorded by the finance offices unless the routing setting "Who says Received for a responsibility center" names another group. Settings: Finance settings → Routing & attachments. Guide: Cashier → Log the documents your office receives | Nothing required. Which offices must log receipt, and whether *Too long* counts working days, is question 18 | — |
| PL-56 | ADA preparation | ADA for Fund 101 | Has | Fund 01 ADA through the MDS and the LDDAP-ADA. Since the fixes of 2026-12-16 the unused cash of an NCA past its *Valid until* date is not paid out on a fund 01 voucher from the MDS account (`fx.checkNcaValidity` in `finance-budget.js`, at payment): as the ledger does not record which NCA paid what, each payment is taken from the received NCA that expires first; a reversion entry counts against what lapsed. The year-end reversion itself is not built (see "Year-end NCA reversion" under Gaps) | Nothing to build as asked | — |
| PL-57 | Authority to Debit/Credit | Authority to Debit/Credit Account for Funds 163 and 164 (two campuses) | Partly | ADA payments from the bank accounts of funds other than 01; only the LDDAP-ADA prints; no campus books (FINANCE-PLAN §4) | Funds per campus (PL-42), and a printed Authority to Debit/Credit Account for commercial bank accounts in the bank's format | M |
| PL-58 | List pages | Load records with a default status, and fetch again when the filter changes | Partly | Lists open on a default tab (DVs "For certification", JEVs "Posted and drafts"); the filter dropdowns still need **Find** or **Show** | Submit the filter form when a dropdown changes (`public/js/finance/views/*`) | S |
| PL-59 | Home page | The home page is blank after sign-in; add a dashboard | Has | Finance dashboard (`views/dashboard.js`, `server/finance-dashboard.js`; reworked 2026-12-17): one day sheet per person from their offices' permissions. "Waiting for you" lists what each office has to certify, approve, post or receive, oldest first, with a side sheet to act on it; beside it cash by fund, budget obligated and still free by class, collections, receipt booklets and checks not yet released | Nothing to build | — |
| PL-60 | Finance settings > Employee | Duplicate employee records; no check for an existing email or name | Not ATLAS | Safeguards: usernames are unique (`validateUserFields`), so are employee numbers (`server/hris.js`); one account per employee; cards are unique by name and TIN; applicant sign-up and student registration never create a second account for an email already in use. Accounts made by an administrator or HR, and employee records, are not checked for the same email or name. ATLAS also creates duplicates itself: a former employee who signs up as an applicant becomes a second record (HRIS PL-005) | Warn on the same email, or the same name and birth date, when creating an employee or account; a duplicates report for the import | (in HRIS PL-005) |
| PL-61 | Finance settings > User accounts | Test accounts with disposable emails, one an admin, in production | Not ATLAS | Demo records are flagged (`demo: true`, `example.edu`) and removed in one step (`DELETE /api/admin/demo`); only administrators create Finance accounts | A configurable list of blocked email domains, and a list of accounts that have never signed in | S |
| PL-62 | Accounts > Setup | Purpose of the setup screen unclear; cannot add or delete | Not ATLAS | Each Finance settings tab is explained in `docs/guides/accountant.md` | Nothing to build | — |
| PL-63 | Accounts > Transaction No. | JEV series per journal type within each fund | Partly | The JEV format has {F} but no journal token | A {J} token (GJ, CRJ, CDJ, CKDJ, ADA), so the series runs per fund and journal (theme 1) | S |
| PL-64 | Accounts > Transaction No. | Journal summaries also numbered per fund | Partly | Journals are listed and filtered per fund and journal, but not numbered as summaries | The same {J} token for numbered journal summaries (PL-120) | S |
| PL-65 | Chart of accounts | Delete accounts that are unused and have no balance | Partly | Accounts can be switched off: a switched-off account leaves the pick lists and refuses postings. They cannot be deleted; default accounts are added back on update (`mergeChart`) (council 2026-12-09: Missing → Partly) | Partly declined (as the council's decline note): accounts with balances or use are deactivated, never deleted; added accounts never posted to can be hidden from the lists; default accounts are hidden, not removed | S |
| PL-66 | Chart of accounts | Inactivate an account only when it has no balance | Partly | Switching off is refused only for the accounts the modules post to (`PUT /api/finance/accounts/:code`) | Also refuse it while the account has a balance in any fund | S |
| PL-67 | Chart of accounts | Show header and sub-header accounts in another colour | Partly | A flat list of 8-digit accounts; the groups come from the code (`GROUPS`, `MAJOR`) | Shaded heading rows for group, major group and sub-major group | S |
| PL-68 | Chart of accounts | Account types: Class, Header, Sub-Header, Detail; drop "Detail Cash" | Has | No account-type dropdown: the level comes from the code, and only detail accounts take entries | Nothing to build (heading rows: PL-67) | — |
| PL-69 | Beginning balance | One beginning balance per fund; the "New" button disappeared | Has | Beginning balances are opening JEVs dated January 1 in Journal entries, in any fund, with no limit. The `'opening'` source kind is accepted (`server/finance.js:678`), but nothing creates it | A labelled "Beginning balance" source on the JEV (still to build) and the CSV import from PL-01 | — (go-live: S) |
| PL-70 | Beginning balance | Subsidiary ledger button for beginning balance accounts | Has | JEV lines take a card, which makes the subsidiary ledger | Nothing to build | — |
| PL-71 | Beginning balance | Restore a cancelled beginning balance to "For Posting" for editing | Partly | Drafts stay editable until posted; a posted entry is reversed and never reopened (GAM) | "Copy as a new draft" from a reversed entry, so no amount is retyped | S |
| PL-72 | All modules | "Company" filled in automatically | Has | Entity name from the Finance settings (blank uses the school's name), on every form | Nothing to build | — |
| PL-73 | JEV | Unit/Office and Division not mandatory | Has | The office is optional on JEV lines (`manualFields`) | Nothing to build | — |
| PL-74 | JEV | Journal types: add "Advice to Debit Account", remove "Purchase" and "Sales" | Partly | Four fixed journals (`JOURNALS`: GJ, CRJ, CDJ, CKDJ); ADA payments post to the CDJ | The journal list as a lookup tied to the GAM books, with an ADA journal and a journal chosen per source (theme 5) | S |
| PL-75 | JEV | Fund list: add Business Related Fund, drop Trust Receipts | Configurable | Finance settings → Funds & offices switches clusters 01–07 on and off; a cluster in use cannot be removed | Already set by an admin | — |
| PL-76 | JEV | The Subsidiary Ledger button does not work | Not ATLAS | ATLAS keeps a subsidiary ledger on each card (Card file) | Nothing to build | — |
| PL-77 | JEV | Cancel does not work on posted JEVs | Not ATLAS | ATLAS reverses a posted manual JEV with an opposite entry; module entries are undone in their module where it has a cancel (vouchers, receipts); the IAR, NCA, RCD, deposit, liquidation, remittance, RSMI, count and depreciation have none yet (a fix pending) | Nothing to build for the vendor's bug | — |
| PL-78 | JEV | Restore cancelled JEVs to "For Posting" for editing | Partly | Same as PL-71 | Same as PL-71 | (in PL-71) |
| PL-79 | JEV | Delete button for cancelled JEVs | Partly | Drafts can be deleted; posted and reversed entries stay on the books | Do not build for posted entries: COA keeps them | — |
| PL-80 | JEV | JEVs from a liquidation still editable before posting | Partly | The accountant enters the liquidation's lines, but saving posts the JEV at once (`POST /api/finance/liquidations`), and the liquidation cannot be undone once saved | An option to save a liquidation as a draft JEV, posted after review | S |
| PL-81 | Closing entries | Accounts cannot be added in "New Transaction" | Not ATLAS | ATLAS makes the year-end closing entry itself, once per fund (`POST /api/finance/closing`) | Nothing to build | — |
| PL-82 | Closing entries | Load all income and expense accounts with their balances | Has | The closing entry takes every revenue and expense balance automatically. Since the fixes of 2026-12-16 a reversed closing entry is treated as a closing entry by the closing, the Statement of Financial Performance and the Statement of Changes in Net Assets/Equity, so a year closed, reversed and closed again counts its revenue and expenses once | GAM closes through Revenue and Expense Summary (30301010), then to Accumulated Surplus/(Deficit); today the closing entry goes straight to surplus (`server/finance.js:422`): build the two-step close | S |
| PL-83 | Book of accounts | Unclear; should list the General, Cash Receipts, Cash Disbursement, Check Disbursement and ADA journals | Partly | Journal entries filters the four journals; there are no printed books in the GAM column layout | Printable books of accounts (App. 1–4) per fund and month, and the ADA Disbursement Journal (App. 52) | M |
| PL-84 | Bank reconciliation | Nowhere to enter bank statements, balances or transactions; saving fails | Partly | Book balance, statement balance and cleared book items are ticked; deposits in transit and outstanding checks are computed; saved per account, fund and month (`/api/finance/bank-recon`) | Add bank-side items (charges, interest, credits not in the books) and the printed BRS: App. 80 (MDS accounts) and App. 81 (AGDB accounts). The save failure is the vendor's bug | M |
| PL-85 | Bank reconciliation | Upload statements, pull JEVs, match, find reconciling items, attach documents, compute the adjusted balance | Partly | Cash-in-bank lines are pulled from JEVs and ticked by hand; the adjusted balance is computed | Statement import (CSV), automatic matching by amount, check no. and date, a list of reconciling items, the statement attached, and a draft adjusting JEV | L |
| PL-86 | Journal reports | All journal reports under one button with a dropdown | Has | Journal entries is one screen with a Journal dropdown | Nothing to build | — |
| PL-87 | General ledger | Running balance after each movement | Has | Ledgers: balance forward and a running balance (`/api/finance/ledger/:code`) | Nothing to build | — |
| PL-88 | Account transactions | Summary of transactions per account (e.g. Due to BIR) | Has | Ledgers: pick an account, fund and period; CSV export | Nothing to build | — |
| PL-89 | Subsidiary ledger | Running balance after each movement | Has | Card ledgers with a running balance (`GET /api/finance/cards/:id`). A fix pending: payroll payables are not yet carried on the agencies' cards, so those ledgers do not tie to the control accounts | Nothing to build as asked | — |
| PL-90 | Subsidiary ledger | Pick the account first, then only the names under it | Partly | The subsidiary ledger opens from the card (name first) | Subsidiary ledger by account: pick it, see the cards with balances, open one | S |
| PL-91 | Summary of fixed assets | Belongs under the Supply Office | Has | Property, Depreciation and Property reports are in the supply officer's Property section | Nothing to build | — |
| PL-92 | Financial statements | Retitle as "Statement of Changes in Net Assets/Equity" | Has (2026-12-16) | Finance → Financial statements → **Changes in net assets/equity** (2026-12-16; `server/finance-statements.js`, `views/statements.js`; `GET /api/finance/statements/changes`), with the PPSAS 1 title and rows: balance at January 1, changes in accounting policy, prior-period errors, restated balance, changes recognized directly, surplus or deficit (from the Statement of Financial Performance), other changes, ending balance. By component, per fund or consolidated, with the prior year when ATLAS has its books; the ending balance is checked against the Statement of Financial Position. The accountant can retag the entry behind a movement (audited). Since the fixes of 2026-12-16 a manual entry to Accumulated Surplus starts as *Not yet tagged* (a warning row in the statement and in the notes) and the notes cannot be finalized until it is tagged; entries made by the modules count as other changes. Guide: Accountant → Read the Statement of Changes in Net Assets/Equity | Nothing required | — |
| PL-93 | Financial statements | All statements under one button with a dropdown | Has (2026-12-16) | Financial statements is one screen with a tab for each statement (2026-12-16): Position & performance, Changes in net assets/equity, Cash flows, Notes and Full set (`views/statements.js`) | Nothing required | — |
| PL-94 | Financial statements | Add the Statement of Cash Flows and the Notes | Has (2026-12-16) | Financial statements → **Cash flows** (2026-12-16; direct method, `GET /api/finance/statements/cash-flows`): each cash entry is placed by the account on its other side, through a map that follows the Revised Chart of Accounts and that the school can change (Finance settings → Cash flow map, audited); payments of payables follow the IAR (equipment under investing); the ending cash is reconciled with the trial balance and any difference shown; since the fixes of 2026-12-16 Tax Remittance Advices are shown gross (received as an inflow, remitted to BIR as an outflow), and two checks are made: the subsidy from the national government against the NCA cash, and an operating reconciliation (surplus, non-cash items, working capital, cash adjustments to equity), with any difference shown to explain; per fund or consolidated, year or year to date; drill-down with CSV. **Notes**: a template of fourteen notes to write, with figures from the books (including the PPE schedule by class and a check of property against the books; since 2026-12-16 the property note includes Land and any property account without a depreciation account, and shows accumulated depreciation at 1 January, for the year, on disposals and at 31 December); versions per year and fund; finalized after year end, which freezes the figures; reopened with a reason. **Full set** prints every statement and the notes with their signatories. Guides: Accountant → Read the Statement of Cash Flows, Change the cash flow map, Write the notes to the financial statements, Print the full set | Nothing to build as asked. Limits: the Statements of Financial Position and Performance have no prior-year column yet; the budget note is text only. Showing TRAs gross is to confirm with the COA auditor. Match the formats to CBSUA's last submitted full set (question 8) | — |
| PL-95 | Statements / Trial balance | Formats should follow the office's existing reports | Partly | Formats follow PPSAS/GAM, per fund or combined | Report templates (headings, columns, prior-year comparison, signatories) built from CBSUA's samples (theme 3) | M |
| PL-96 | Cash Disbursement Journal | Liquidations of SDO and payroll advances belong in the CDJ, with the summary for posting | Partly | Liquidations post to the GJ (`finance-cash.js`); payroll payments to the CKDJ/CDJ | SDO and payroll-advance liquidations (Report of Cash Disbursements, App. 41) post to the CDJ; travel liquidations (Liquidation Report, App. 44) stay in the GJ; a monthly summary for posting to the GL. Question 14 asks COA only to confirm | S |
| PL-97 | Budget vs Actual | Belongs under the Budget Office | Has | The SCBAA is in Budget reports | Nothing to build | — |
| PL-98 | Liquidation | All account titles selectable when posting | Partly | Lines are limited to the object codes on the advance's ORS (budget control) | Allow other expense codes of the same allotment class, with an ORS adjustment prompted. Keep the check. ATLAS also prepares the object-code NORSA/NBURSA (App. 12/15) for the Budget Officer, so the RAOD/RBUD by object code agree with the ledger | M |
| PL-99 | BUS | BUS should be the ORS for Regular Agency Fund and the BURS for IGF | Has | `obligationForm`: fund 01 → ORS, every other fund → BURS | Nothing to build | — |
| PL-100 | BUS / DV | One BUS/ORS, many DVs for staggered payment, never above the obligation | Has | Charges per ORS line; vouchers not yet paid are counted (`pendingByLine`). A delivery is charged to its own object code line (since the fixes of 2026-12-16, as PL-06) | Nothing to build as asked | — |
| PL-101 | BUS / DV | Expense accounts debited from the BUS are only suggestions the preparer can replace | Partly | Debits come from the ORS lines (Accounts Payable for a PO) and cannot be changed | The DV preparer may change the debit within the same allotment class, with the ORS line still charged and the change shown at Box C. ATLAS also prepares the object-code NORSA/NBURSA (App. 12/15) for the Budget Officer, so the RAOD/RBUD by object code agree with the ledger | M |
| PL-102 | JEV integration | Link the depreciation schedule, NOD summary and RSMI summary to JEV creation | Partly | The depreciation run and the RSMI post their JEVs (`finance-supply.js`); the IAR posts the delivery; there is no NOD. A fix pending: the RSMI and the physical count post to the fund picked on screen, as stock carries no fund | A NOD document before the IAR (PL-114), in the procurement pipeline wave | M |
| PL-103 | JEV integration | UIS assessment and collection of student fees into JEVs | Partly | Collections: O.R.s → RCD → CRJ entry. Since 2026-11-29 Academic assesses each student from an approved fee schedule whose lines are Finance revenue items (Finance settings → Banks & fees); the registrar issues an order of payment; the cashier's O.R. on it (Finance → Revenue → Orders of payment) credits each line's revenue account, and the RCD posts the CRJ. Assessments post nothing to the books: no receivable from students, and the free higher education share billed to UniFAST is not recorded as due from CHED. **Also open (2026-11-30):** online collections debit Cash–Collecting Officers and need a deposit slip, where e-collections land in the bank; there are no refunds (an over-payment after a re-assessment, a cancelled paid document request); the FHE billing CSV is recomputed from current assessments, not frozen; grants that reduce fees are never billed to the sponsor (LGU, private) | First the Chief Accountant and the COA auditor decide whether student fees are recorded at assessment (accrual, PPSAS) or on collection (question 16). On accrual: one term summary JEV per fund and campus at assessment (Dr Accounts Receivable for the students' share, Dr Due from NGAs for the CHED/UniFAST FHE share, Dr Due from LGUs for LGU grants; Cr School Fees), the O.R. crediting the receivable, and a Schedule of Accounts Receivable (App. 55) tied to the ledger. Either way: a numbered, frozen UniFAST billing per term and campus, matched per student to UniFAST's payment (UIS-PL-26); sponsor receivables (UIS-PL-28); refunds by DV linked to the O.R. | M + S |
| PL-104 | JEV integration | View the payroll details behind the automated entry and adjust it | Partly | Payroll ORS and DVs carry the General Payroll id in their particulars; a draft DV can be edited | A link from the voucher to the payroll register in People, and a review step before it is submitted | S |
| PL-105 | Disbursement > BIR 1600 | Retitle as "Alphalist of Taxes Withheld", listing every tax to remit | Partly | Taxes withheld: monthly summary by fund and ATC, quarterly alphalist of payees, BIR 2307 (`/api/finance/taxes*`). Payroll tax is a voucher deduction, so it is not on these lists. The job-order and contract-of-service EWT and percentage tax are booked as compensation tax, so they are missing from the 2307 and the alphalist too (a fix pending). HRIS PL-009 is the same alphalist | A monthly Alphalist of Taxes Withheld per payee and ATC, including compensation tax from payroll | (in HRIS PL-009) |
| PL-106 | All reports | All signatories in uppercase | Partly | Printed forms show signatory names in capitals (`.f-sign .f-line` in `public/css/finance.css`); the signature rows on report screens do not | Same style on report signature rows, as a template setting | S |
| PL-107 | Finance settings > setup screens | Setup screens accept duplicate active records and invalid values | Not ATLAS | ATLAS refuses duplicate codes for offices, PAPs, ATCs and stock numbers (`codeList`, `itemFields`); units of measure are free text | Lookup lists (units, delivery terms) with unique active values and checked numbers (theme 5) | S |
| PL-108 | Employee data from HRIS | Names in inconsistent capitalization | Not ATLAS | Names are stored as typed (`validateUserFields`); nothing standardizes them | Optional name normalization on entry and import, keeping particles such as "de la" | S |
| PL-109 | Semi-expendable property | IIRUSP missing | Has (2026-12-16) | Finance → Property → **Disposals (IIRUSP)**, or **Report unserviceable (IIRUSP)** on an item (2026-12-16; `server/finance-semi.js`, `/api/finance/iirusps`): one numbered report for several items of one fund cluster, a mode of disposal per item (destruction, public auction, negotiation, transfer without cost, others), the appraised value, the inspection and the accountable officer. Approved or refused as a whole by someone other than the reporter; items come off the books only once approved; an item is taken off, or the whole report withdrawn, with a reason. After approval, the disposition (witness, O.R. no. and amount of a sale). Since the fixes of 2026-12-16: a sale must quote an official receipt issued in ATLAS, in the same fund, coded to sale of unserviceable property, for at least the amount of the items sold; changing a recorded disposition needs a reason, and the earlier one is kept (**Earlier dispositions**); an item never issued is written off to Impairment Loss–Inventories, a transfer to Accumulated Surplus. Prints on A4 landscape (Annex A.10). Guides: Supply officer → Report unserviceable semi-expendable property (IIRUSP); Approving officer → Approve a report of unserviceable semi-expendable property (IIRUSP) | Nothing required. Confirm the annex number, who signs "Approved by", and whether a COA witness is needed for every disposal (question 15) | — |
| PL-110 | Semi-expendable property | RegSPI missing | Has (2026-12-16) | Finance → Property reports → **RegSPI** (2026-12-16; Annex A.4, `GET /api/finance/regspi`): by fund, period, value class (high or low value, by the threshold) and account; one row per unit per event (ICS issue, return with its RRSP no., re-issue, disposal), with the running balance; Print and CSV. Guide: Supply officer → Print the RegSPI and the RSPI | Nothing required. Each unit is its own record (one ICS for a batch is not built); the annex number to confirm (question 15) | — |
| PL-111 | Semi-expendable property | RSPI missing | Has (2026-12-16) | Finance → Property reports → **RSPI** (2026-12-16; Annex A.7, `GET /api/finance/rspi`): per fund and month, numbered `{fund}-{YYYY-MM}`: each ICS issued, then the recapitulation (Dr semi-expendable expense, Cr inventory) with the JEV numbers, checked against the ledger; Print and CSV. Guides: Supply officer → Print the RegSPI and the RSPI; Accountant → Check the RSPI against the books | Nothing required. The annex number to confirm (question 15) | — |
| PL-112 | Equipment / semi-expendable | Return slip missing | Configurable (2026-11-29, Document circulation) | Finance → System → Document circulation (upload) and Finance → Forms & downloads (download) for the return slip (CBSUA-T-33). A return is recorded with its condition (`POST /api/finance/property/:id/return`); nothing prints. | Owner decision 2026-11-29: as in the ERP, the CBSUA admin uploads this form in Document circulation (the document catalog) and users download it from Forms & downloads and print it; ATLAS builds no template for it for now. Later, if wanted: a printed return slip with its own number series. | — (later: S) |
| PL-113 | Procurement records | SMO access to the approved PPMP, PR, FRA, PO and Job Order | Partly | The Supply & Property Officer sees PRs and POs, and since 2026-12-16 the PPMPs, the APP and the CSE price list (Finance → Procurement planning). The FRA is in Budget reports, under the budget permission. There is no Job Order | A JO (a PO for services), and the FRA given to the SMO through the Roles & permissions editor | M |
| PL-114 | IAR | NOD first, then the IAR by the Inspection Committee and/or SMO | Partly | The supply officer makes the IAR and types the inspector's name (`POST /api/finance/iars`). Since 2026-12-16 the IAR has a routing log and attachments (PL-55, PL-117) | A NOD record; an inspection permission so the committee signs the inspection part while the SMO accepts; who does which is a setting | M |
| PL-115 | PO/JO → NOD → IAR | The PO/JO is the main reference; its details flow into the NOD and IAR | Partly | IAR lines come from the PO | The NOD carries the PO lines too | S |
| PL-116 | Project coordination | The provider assigns a representative to work with each office | Not ATLAS | About the provider, not the software. ATLAS can support it: a settings export/import with preview, change history with undo (`server/config.js`), and the in-app guides | Working method: a focal person per office, sign-off on each configured form, the configuration exported and versioned | — |
| PL-117 | Attachments / routing | Uploaded attachments do not follow the document to the next office | Has (2026-12-16) | **Attachments** on the PR, PO, IAR, ORS/BURS, DV and liquidation report (2026-12-16; `/api/finance/folder/:kind/:id/attachments`, `/api/finance/attachments/:id`), kept encrypted outside the database (`data/finance-files`): PDF, pictures and office files only (no macros or programs), 10 MB each by default (15 at most). Later documents show the earlier ones' files read-only (the DV shows the ORS, IAR, PO and PR files). A file is removed only by its uploader while the document is a draft; after that it is marked superseded with a reason. Every download is checked and logged. **Required attachments** per kind of payment (12 kinds, defaults from COA Circular 2012-001) are edited in Finance settings → Routing & attachments and shown at Box C as attached or missing; certifying with one missing keeps a reason on the DV and never blocks. Since the fixes of 2026-12-16 the reason is asked for by default (a school that already saved its own choice keeps it); the printed voucher ticks *Supporting documents complete* only when nothing required is missing, and otherwise lists what is lacking with the reason; ATLAS's own RFQ and awarded abstract count as the matching documents; the list is labelled ATLAS's default based on COA Circular 2012-001, for the Chief Accountant to confirm, and Box C says so when the list cannot load. Guides: Cashier → Attach files to a voucher; Accountant → Certify a voucher (Box C), Set the required attachments | Nothing required. Confirm the required attachments per kind of payment (question 12). The files are copies: the signed papers stay the official ones for COA | — |
| PL-118 | Collections and receipts | Not presented at the rollout | Has | Revenue: O.R. booklets, receipts, RCD and deposit, RAAF (`finance-cash.js`); since 2026-11-29 also **Orders of payment** from students' assessments, received by the cashier, who issues the O.R. from them (Finance → Revenue → Orders of payment, `views/orders.js`), and the **Fee schedules** the accountant approves (Finance → Revenue → Fee schedules) | Demo it to the Accounting Office and the Cashier's Office after the collections hardening: online payments straight to Cash in Bank; Accounting reviews the RCD and deposit entries the cashier posts; no administrator O.R. cancellation; O.R. dates checked against the booklet's serial order; "Paid outside ATLAS" O.R.s checked against Finance's receipts; a receipt to a student counted against the student's open order of payment; one O.R. serial check across booklets. The Chief Accountant designates in writing who issues orders of payment (GAM App. 28) | S |
| PL-119 | PPMP > PR | No control stopping a PR from going over the office's PPMP | Has (2026-12-16) | A PR is refused when a line's quantity or amount is more than what is left of its PPMP item (2026-12-16; `fx.plan.checkPr` in `server/finance-planning.js`, called from `server/finance-supply.js` when a PR is submitted and again at approval). What is left is the PPMP line (or the APP line, if lower) less the PR lines submitted, approved or ordered, counted exactly to 4 decimals (since the fixes of 2026-12-16); a cancelled PR gives back what it used. With no approved PPMP, only an Indicative one, a line not from the PPMP, or a PPMP line not yet in the approved APP, the PR cannot be submitted, and the message says what to do. No warning mode, no switch, no override (owner decision 2026-12-12). PRs submitted before this, without PPMP lines, are cancelled and filed again from the plan | Nothing required. How an emergency or negotiated purchase outside the PPMP is handled is question 9 (ATLAS blocks it until the PPMP and the APP are amended) | — |
| PL-120 | JEV | Daily consolidation of JEVs not demonstrated | Partly | One JEV per RCD (collections), per paid DV, per RSMI and per depreciation run | An optional daily summary JEV per fund and journal (e.g. one day's checks), keeping the detail per document. Confirm with COA first | M |

### Counts

| Tab | Has | Configurable | Partly | Missing | Not ATLAS | Total |
|---|---|---|---|---|---|---|
| Finance (FMIS) | 53 | 5 | 51 | 0 | 11 | 120 |

Updated 2026-12-16 (fixes from the code review, `docs/guides/whats-new.md`): no status changed in this tab; no Partly row's
remaining gap was closed by them. Text updated: PL-04 (realignment approvals by type and fund; plan vs budget by fund),
PL-05 and 29 (the plan's mode, no splitting, the PhilGEPS posting threshold, quotations' time received, nobody who took part
approves the award), PL-06 and 100 (a delivery charged to its own object code: fix done), PL-07 (no second payroll voucher),
PL-12 (allocations), PL-22 and 24 (PPMP and APP visibility; contributors cannot approve; modes and exact quantities),
PL-36, 39, 44 and 47 (a certified cash report's period is closed; the ACIC after the day's last check), PL-51 (a used bank
account keeps its ledger account, fund and type), PL-54 (FAR No. 4 counts each payment once), PL-55 (Received only at the
office a document was sent to), PL-56 (NCA validity at payment), PL-82 (a reversed closing entry: fix done), PL-92 and 94
(untagged Accumulated Surplus entries; TRAs gross and the cash flow checks; the property note), PL-109 (sale O.R., disposition
history, disposal accounts), PL-117 (the Box C reason asked for by default; what is lacking printed on the voucher) and
PL-119 (exact quantities); theme 6, questions 8, 9, 10 and 12, and the NCA gap.

Updated 2026-12-16 (owner asked to finish every Missing row): all 25 Missing rows moved to Has, so no FMIS row is Missing
now. Procurement planning (PL-04, 22, 24, 25, 26, 28, 119: the PPMP, the APP, the CSE price list, PRs made from the PPMP
and blocked beyond it, Plan vs budget and realignments); the RFQ (PL-29); the cashier's reports (PL-36 RCI, PL-37, 41 and 46
"Noted by", PL-47 to 50 the ACIC with each field locked until COA and the bank agree in writing, PL-51 the bank account type,
PL-54 FAR No. 4); the routing log and attachments (PL-55, PL-117); the Statement of Changes in Net Assets/Equity, the Statement
of Cash Flows and the Notes (PL-92, PL-94, with the limits in the row); the IIRUSP, RegSPI and RSPI (PL-109, 110, 111). Two
Partly rows moved to Has because the code now meets them: PL-39 (the Report of ADA Issued for a day, month, year or range) and
PL-93 (every statement on one screen). Text updated, status kept: PL-03, 05 (the RFQ and abstract exist; the BAC resolution and
notice of award do not; effort L to M), 08, 09, 23, 27 (the APP reference now comes from the APP lines), 30, 34, 38, 44 and 45
(a monthly RAAF exists for O.R. booklets; checks are still not accountable forms), 113 and 114. Missing 25 to 0, Has 26 to 53,
Partly 53 to 51.

Updated 2026-12-16 (owner asked to build PL-12 and PL-13): PL-12 (budget by office, with the office's share checked at
Box B) moved from Missing to Has; PL-13 (the Fund/Resource Allocation) from Missing to Partly until CBSUA's sample is
matched. PL-08's remaining work is now only the alerts. Print on Budget reports works again.

Updated 2026-12-12 (council check of every row against the code and the whole-application review of 2026-12-11): no
status changed in this tab. Text corrected: Print on some report screens (Unreleased checks, the bank reconciliation) is
being fixed, so CSV or the browser's print is offered meanwhile; PL-109 (disposal in two steps since 2026-12-09); PL-27 (the
reference is typed, not checked against an APP); PL-77 (which modules can undo an entry); the GAM appendices of the ADA
journal (App. 52) and the bank reconciliation (App. 80 and 81); theme 6. Fixes pending written into PL-06, 07, 08, 53, 56,
82, 89, 100, 102, 105 and 118.

Updated 2026-12-09 (Batch 1 built, `../../2026-12-missing/README.md`): PL-27 (every submitted PR, and a PO made without
one, cites its APP line; owner decision 3), PL-52 and PL-53 (Unreleased checks, by year) moved from Missing to Has.

Updated 2026-12-09 (council on the Missing rows, `../../2026-12-missing/README.md`): PL-65 moved from Missing to Partly
(accounts can be switched off), PL-17 from Missing to Not ATLAS (a habit of the other vendor's entry screen).

Updated 2026-11-30 (council review applied): PL-15 moved from Has to Partly (the payroll ORS is not split by PAP),
PL-34 from Configurable to Partly (a report was asked for; no tag), and PL-27 from Has to Missing (owner decision 3).

Updated 2026-11-29: PL-106 moved from Has to Partly (signature rows on report screens are not in capitals yet).

## Configurability themes

### What ATLAS's configuration center has today

**The settings catalog** (`shared/settings-catalog.js`) has two Finance areas:
- *Finance: entity, funds, offices and banks*;
- *Finance: numbering, taxes and rules*.

**The Admin panel's Settings center** (`server/config.js`) covers both areas. It can:
- search the settings and compare each value with its default;
- reset to the defaults;
- keep a change history with undo;
- export the school's settings as a file, and import one with a preview.

**The Finance Finance settings** (`views/control.js`, `PUT /api/finance/settings`) sets:
- entity, fiscal year, fund clusters, offices (code, name, head) and PAPs;
- bank accounts (with their type, MDS or commercial, since 2026-12-16) and fees;
- the signatories (name and title), including the BAC and the office whose head notes the cashier's reports;
- the formats of the document number series;
- the ATC table;
- thresholds, deadlines and period locks;
- since 2026-12-16, the cash flow map, and the routing offices and required attachments (Routing & attachments).

It refuses to remove a fund, office, PAP, bank account or ATC that a document already uses.

**Since 2026-11-29 also:**
- fee schedules, prepared by the registrar in Academic and approved by the accountant under Finance →
  Revenue → Fee schedules, each line tied to a revenue item from Banks & fees;
- Document circulation (Finance → System → Document circulation): CBSUA's own Finance forms, with versions,
  kept by the Chief Accountant.

**Roles & permissions** (`shared/roles.js`):
- changes per account type (`roleOverrides`);
- grants per account (`user.access`);
- some permissions stay with administrators only.

**Hard-coded in `shared/finance.js`:**
- the fund clusters and journals;
- the statuses of every document;
- the modes of procurement and payment;
- the natures of payment;
- the signatory keys;
- the forms and their layouts.

The themes below are mostly about moving these into the center without breaking the rules they enforce.

### 1. Number series (per fund, journal, document or report; reset period; format)
**Items:** PL-10, PL-18, PL-20, PL-38, PL-40, PL-63, PL-64, PL-120 (and PL-112 later, if a printed return slip is built; the form is in Document circulation now).

**Today:** `formatNo` and `fx.nextNo` support {F}, {YYYY}, {YY}, {MM} and {N}. A series restarts for each value of the tokens it contains. Admin numbering (`shared/numbering.js`) also validates formats (`formatProblem`) and skips numbers already used.

**Add:**
- a reset period separate from the format (never, yearly, monthly);
- a {J} journal token and a campus token;
- the fund passed to every series;
- separate `burs` and report series;
- the same `formatProblem` validation for Finance formats.

**Must stay fixed:** issued numbers are never reused or edited, and gaps are explained (COA). The format can change only for numbers not yet issued.

### 2. Signatories by role, not by person
**Items:** PL-23, PL-37, PL-41, PL-46, PL-49, PL-106.

**Today:** fixed keys (head, accountant, budget, cashier, supply, inspector and, since 2026-12-16, the BAC Chairperson, Vice-Chairperson and members) with a typed name. Signed documents keep who actually signed (`certifiedBy`, `approvedBy`). Since 2026-12-16 the head of the office picked in Signatories signs "Noted by" on the RCI, the Report of ADA Issued and the RAAF, taken from the offices' Head column and frozen when the report is certified (PL-37, 41, 46). The other slots are still fixed keys.

**Add:** each form's signature slot gets a rule:
- a role key;
- the head of the preparer's office;
- whoever holds a permission;
- a named person.

The rule is resolved at print time and frozen once the document is signed. A case style (uppercase) is set per template.

**Must stay fixed:** the Box C and Box D signers, and separation of duties.

### 3. Report periods and report templates
**Items:**
- periods: PL-36, PL-39, PL-45, PL-53, PL-54;
- templates: PL-34 (form through Document circulation for now), PL-44, PL-47–PL-50, PL-95, PL-105, PL-13.

**Today:** each report has its own selector: month (RSMI, taxes), quarter (alphalist), as-of date (TB, aging), range (ledger, statements) or year (SAAODB). Some reports export CSV. Since 2026-12-16 the cash reports (RCI, Report of ADA Issued, ACIC, FAR No. 4, monthly RAAF) share one period picker (a day, month, year or range, as each report allows), keep a certified copy as signed, and export Excel (.xlsx) as well as CSV (`server/xlsx.js`, `shared/report-doc.js`). The ACIC's prescribed fields are locked until the COA auditor and the bank agree in writing. There is no template layer.

**Add:**
- one period picker (day, month, quarter, year, range) for every register-type report;
- report templates: title, optional columns, signature block, header and logo;
- Excel export.

**Must stay fixed:** the columns and certifications COA, DBM or BIR prescribe (ACIC, RAAF, FARs, 2307). Removing one needs the auditor's written agreement, so the template should mark which columns are optional.

### 4. Funds and modes of payment
**Items:** PL-02, PL-11, PL-42, PL-51, PL-56, PL-57, PL-75, PL-99.

**Today:**
- seven GAM clusters, each switched on or off;
- bank accounts and fees per cluster; since 2026-12-16 each bank account is typed MDS sub-account or commercial, and only MDS accounts get the ACIC (PL-51);
- ORS for 01, BURS for the others;
- four fixed payment modes;
- the cash account chosen in code (01 and 07 pay through the MDS, other funds through their bank account);
- one set of books per cluster for the whole institution (no campus books).

**Add:** funds under a cluster, each with:
- its code (CBSUA uses 101, 161, 163 and 164), name and campus;
- its bank accounts, each flagged MDS/government servicing bank or commercial;
- the modes of payment it allows (check, ADA, Authority to Debit/Credit).

The books and reports stay per cluster, with sub-fund filters.

**Must stay fixed:**
- ORS vs BURS by cluster (JC 2013-1);
- one LDDAP-ADA per cluster.

### 5. Lookup lists without duplicates
**Items:** PL-11 (fee categories), PL-33, PL-35 (later; the forms are in Document circulation now), PL-43, PL-74, PL-96, PL-107.

**Today:** journals, statuses, modes and natures are constant arrays. Offices, PAPs and ATCs refuse duplicate codes. Units of measure and delivery terms are free text.

**Add:** one generic lookup list (unique code, label, active, order). Where the code depends on an entry, it is mapped to a fixed internal meaning: a status label maps to an internal state, a journal to a GAM book. Every lookup that drives logic keeps its internal values; only labels and optional entries change.

### 6. Procurement planning documents and versions (indicative, amended, supplemental)
**Items:** PL-04, PL-22, PL-24, PL-25, PL-26, PL-27, PL-28, PL-113, PL-119.

**Today (built 2026-12-16):**
- a PPMP per office and year, with versions (Indicative, Final, Amended, Supplemental) and their history; an approved plan is never edited;
- the APP consolidated from the approved PPMPs, with the same versions, and flagged for an amendment when a PPMP changes;
- a yearly CSE price list, loaded from a CSV file, as the default unit cost;
- PRs made from the PPMP lines, with the APP reference taken from the APP (PL-27), and blocked beyond what is left of a line (PL-119, owner decision 2026-12-12: no warn mode, no switch);
- Plan vs budget per fund cluster, and realignments as approved documents with the approval their type needs (PL-04; since the fixes of 2026-12-16);
- employees see only the PPMPs they prepared, changed or submitted, and nobody who prepared, changed, submitted or consolidated a plan approves it (2026-12-16).

**Still to add:**
- the GPPB print layouts of the PPMP and APP, and the APP-CSE if CBSUA needs it from ATLAS;
- users linked to their office, so an employee prepares only their own office's PPMP (any employee can still start a new version of any office's PPMP);
- a Job Order, and the SMO's access to the FRA (PL-113).

Stages, documents and modes follow RA 12009 (the New Government Procurement Act) and its IRR, not RA 9184.
Time the go-live to the FY 2028 indicative PPMP (early 2027; the BAC to confirm).

### 7. Workflow stages, routing and attachments
**Items:** PL-05, PL-09, PL-33, PL-35 (later; the forms are in Document circulation now), PL-55, PL-114, PL-117.

**Today:**
- fixed state machines: PR → PO → ORS → IAR → DV Boxes A–E;
- separation-of-duties checks in the server;
- notifications through the bell;
- an audit trail;
- since 2026-12-16: a routing log with "received" and "forwarded" times per office and Document tracking (PL-55); attachments that follow the document, with the required attachments per kind of payment checked at Box C (PL-117); the RFQ and the abstract of quotations, with the award approved, before the PO (PL-05, PL-29).

**Add, per document type:**
- configurable steps (step name, who acts by permission or office head, an amount threshold, optional or required);
- the remaining procurement stages per mode of procurement (BAC resolution, notice of award, NOD), per RA 12009 and its IRR.

**Must stay fixed:** steps can be added but the legal ones cannot be removed or reordered:
- Box B before a PO is approved;
- Box C, then Box D, by different people;
- the requester never approves.

### 8. Budget per office and organization levels
**Items:** PL-03, PL-08, PL-12, PL-13, PL-19.

**Today:** allotments per fund, PAP and class, distributed to the offices (PL-12) and printed as the FRA (PL-13); Plan vs budget sets each office's PPMP beside its allocation (PL-04); offices are a flat list.

**Add:**
- an office hierarchy (division → unit);
- allocations per office under each allotment;
- an optional line-item budget by object code;
- alert thresholds;
- the FRA printed from the allocations.

## Missing forms and reports

| Form or report | Asked in | What ATLAS has today |
|---|---|---|
| Inventory and Inspection Report of Unserviceable Semi-Expendable Property (IIRUSP) | PL-109 | Built 2026-12-16: Disposals (IIRUSP), several items per report, approved by a second person, printed (Annex A.10) |
| Registry of Semi-Expendable Property Issued (RegSPI) | PL-110 | Built 2026-12-16: Property reports → RegSPI, with Print and CSV |
| Report of Semi-Expendable Property Issued (RSPI) | PL-111 | Built 2026-12-16: Property reports → RSPI, checked against the ledger |
| Return slip for equipment and semi-expendable items | PL-112 | Return recorded; the form is in Document circulation (owner decision 2026-11-29) |
| RAAF covering checks (monthly) | PL-44, PL-45 | Monthly RAAF (2026-12-16), certified, for O.R. booklets only: checks are not accountable forms yet |
| FAR No. 1-A, FAR No. 2, FAR No. 2-A | PL-14 | FAR No. 1 (SAAODB), FAR No. 3, RAOD, SCBAA |
| Monthly Report of Disbursements (FAR No. 4) / Report of Disbursement for Fund 101 | PL-54 | Built 2026-12-16: Cash reports → Disbursements (FAR 4), per fund and month, certified; Print, CSV and Excel |
| Fund/Resource Allocation (FRA) | PL-13, PL-113 | Built 2026-12-16: Budget reports → FRA, from the allocations per office; the layout waits for CBSUA's sample |
| Statement of Cash Flows | PL-94 | Built 2026-12-16: Financial statements → Cash flows (direct method), with the cash flow map in the Finance settings |
| Statement of Changes in Net Assets/Equity | PL-92, PL-93 | Built 2026-12-16: Financial statements → Changes in net assets/equity |
| Notes to the Financial Statements | PL-94 | Built 2026-12-16: Financial statements → Notes, a template with figures from the books, finalized per year; Full set prints them all |
| Alphalist of Taxes Withheld (monthly, all taxes including compensation) | PL-105 | Monthly summary by ATC, quarterly alphalist of payees, BIR 2307 |
| Report of Checks Issued (RCI, App. 35) | PL-36, PL-38 | Built 2026-12-16: Cash reports → Checks issued (RCI), certified, with "Noted by"; Print, CSV and Excel. Not numbered |
| Report of ADA Issued (App. 13) | PL-39, PL-40 | Built 2026-12-16: Cash reports → ADA issued, as the RCI; not numbered |
| Advice of Checks Issued and Cancelled (ACIC, App. 39) | PL-47–PL-51 | Built 2026-12-16: Cash reports → ACIC for MDS accounts, numbered, each field locked until the COA auditor and the bank agree in writing |
| Cancelled checks report; Request and Notice of Check Cancellation | PL-34, PL-35 | Voids recorded on the DV and shown as cancelled on the RCI and the ACIC; no cancelled-checks report of its own; the forms are uploaded to Document circulation (owner decision 2026-11-29) |
| Unreleased checks report | PL-52, PL-53 | Built 2026-12-09 (Unreleased checks; CSV, or the browser's print until the Print button is fixed) |
| Authority to Debit/Credit Account (commercial bank funds) | PL-57 | LDDAP-ADA print only |
| Printed books of accounts (App. 1–4), and the ADA Disbursement Journal (App. 52) | PL-83, PL-96 | On-screen journal list |
| Bank reconciliation statement print with bank-side items (App. 80 for MDS accounts, App. 81 for AGDB accounts) | PL-84, PL-85 | The reconciliation on screen, with no CSV and no signature lines; Print on it is being fixed (the browser's print works meanwhile) |
| PPMP and APP (with versions) | PL-04, PL-22, PL-24 | Built 2026-12-16: Finance → PPMP and Annual procurement plan, with versions; prints are plain ATLAS tables with signature lines, not yet the GPPB layouts |
| RFQ, abstract of quotations as a document, BAC resolution / notice of award | PL-05, PL-29 | RFQ and abstract of quotations built 2026-12-16 (Quotations (RFQ)); no BAC resolution or notice of award |
| Notice of Delivery (NOD) and NOD summary | PL-102, PL-114, PL-115 | IAR only |
| Job Order | PL-113, PL-115 | A PO with service lines |

**Found while checking:** these forms are numbered or recorded but have no printout in `views/print.js`:
- PTR/ITR;
- IIRUP;
- the Liquidation Report (App. 44);
- the cash advance's Report of Cash Disbursements.

## Questions for CBSUA

The items below need the office's sample format or a decision before anything is built.

1. **Fund codes (PL-42, PL-57, PL-18):**
   - Which GAM fund cluster and which campus does each of CBSUA's funds 101, 161, 163 and 164 belong to?
   - Which bank account is each fund paid from?
   - Which modes of payment does each fund use?
2. **Samples of the cashier's reports (PL-34–PL-54):** the current cancelled checks report, RCI, Report of ADA Issued, RAAF for checks, ACIC, unreleased checks and Report of Disbursement.
   - The Accounting Office and the COA auditor must confirm in writing which ACIC fields (ACIC No., allocation no., object code, signatories) may be dropped.
   - Is the ACIC limited to the government servicing bank's accounts?
   - Built 2026-12-16 from the GAM, so the samples are to check against: confirm the appendix numbers (RCI App. 35, ACIC
     App. 39, FAR No. 4 App. 23, RAAF App. 67), the ACIC series (year-month-serial, as built), whether the RCI is prepared
     daily or monthly, and whether "Noted by" also goes on FAR No. 4.
3. **Numbering (PL-38, PL-40, PL-63, PL-64):** the exact format of each series, and whether each one resets yearly or monthly.
4. **"Immediate head of office" (PL-37, PL-41, PL-46):** the head of which office? (Decided: the head appears as "Noted by" only.)
   - the preparer's office;
   - the Cashier's Office;
   - the requesting office.
   - (Built 2026-12-16 with one office for every report, picked in Finance settings → Signatories; the demo uses Administrative Services.)
5. **Check statuses (PL-33, PL-35, PL-43):**
   - What does each status mean?
   - Who moves a check from one status to the next?
   - Does "Preparation" for an ADA mean that nothing after it is tracked?
6. **Office structure (PL-12, PL-19):**
   - the list of divisions and units;
   - which level the BUS/ORS should carry;
   - whether budgets are allocated per division or per unit.
7. **Budget reports (PL-13, PL-14):** a sample FRA, and the DBM templates the Budget Office submits (FAR 1-A, 2, 2-A).
8. **Financial statements (PL-95, PL-94):** the office's current SFPos, SFPerf, SCNA/E, Trial Balance and Notes. Are statements per fund, consolidated, or both, and are they compared with the prior year?
   - The SCNA/E, the Statement of Cash Flows and the Notes are built (2026-12-16): send the last full set submitted and its
     SCF. The Tax Remittance Advice is shown gross since 2026-12-16: does the COA auditor agree? Do any accounts map to cash flow lines other than the RCA's? What
     comparative layout should the SFPos and SFPerf use?
9. **Procurement planning (PL-04, PL-22–PL-28, PL-119):**
   - the PPMP and APP templates in use;
   - how the versions are approved;
   - where the CSE price list comes from. (Whether a PR over the PPMP is blocked is decided: it is blocked.)
   - Built 2026-12-16, so also: which GPPB forms and columns the PPMP and APP prints must match, and whether ATLAS must
     produce the APP-CSE for PS-DBM; who approves each document (the head of office for the PPMP and the HOPE for the APP,
     or the HOPE for both; ATLAS uses one approving officer role); the PS-DBM price list's file layout, and who may change
     a price mid-year; the realignment rules built 2026-12-16 (fund 01 appropriations not realigned; a DBM approval for a fund 01
     allotment moved to another class or PAP, or into or out of PS; a Board of Regents resolution in the other funds; the
     school's own authority within one class and PAP), against the current DBM circular; how an emergency or negotiated purchase outside the PPMP is handled (ATLAS blocks it until the PPMP
     and APP are amended); and whether each employee should be limited to their own office's PPMP.
10. **Procurement and inspection (PL-05, PL-30, PL-114):**
    - the stages per mode of procurement;
    - what "supplier name blank" on the PO means;
    - who sits on the Inspection Committee, and who signs which part of the IAR.
    - For the RFQ and abstract built 2026-12-16: one RFQ for every supplier (as built) or a copy per supplier? Is SVP
      posted on PhilGEPS, above what ABC (₱50,000 by default since 2026-12-16, the old RA 9184 figure), and how many suppliers at least? How many BAC members sign the abstract? Does the HOPE approve
      the award, or is a BAC resolution needed first? Who prepares the abstract: the BAC secretariat or the supply office?
11. **Approval routes (PL-09):** for PR, PO and DV, the approvers in order, and any amount above which another approval is needed.
12. **Attachments (PL-117):** the documentary requirements per transaction type that the Chief Accountant checks at Box C.
    Built 2026-12-16 with defaults from COA Circular 2012-001 for 12 kinds of payment, labelled as ATLAS's default: confirm or correct them. How long
    must the electronic copies be kept, and does COA accept them?
13. **Taxes (PL-105):** the "Alphalist of Taxes Withheld" sample. Must it include compensation tax from payroll, and is a BIR file format expected?
14. **Daily consolidation and journals (PL-96, PL-120):** has COA agreed to one summary JEV per day? Confirm that SDO and payroll-advance liquidations (App. 41) go to the CDJ and travel liquidations (App. 44) stay in the GJ.
15. **SMO forms (PL-109–PL-112):** the versions of the IIRUSP, RegSPI, RSPI and return slip in use, since some COA Circular 2022-004 annex numbers are unconfirmed (`docs/finance/RESEARCH-RULES.md`).
    Built 2026-12-16: confirm the annex numbers used (IIRUSP A.10, RegSPI A.4, RSPI A.7), who signs "Approved by" on the
    IIRUSP, and whether a COA witness is needed for every disposal.
16. **Student fees and collections (PL-103, PL-118; UIS-PL-26, 28, 38, 51):**
    - Are student fees recorded at assessment (accrual) or on collection? The Chief Accountant and the COA auditor decide.
    - How is the UniFAST billing recorded: Due from NGAs, or income on receipt?
    - Who is designated in writing to issue orders of payment (GAM App. 28)?
    - Are online payments (e.g. Link.BizPortal) receipted by eOR, and credited straight to Cash in Bank?
17. **The APP rule (PL-27):** what the office meant by "a PR can be created without an APP", and the APP reference the BAC
    wants typed on a PR until planning exists (owner decision 3: a PR must cite an APP line, RA 12009). Partly answered
    by the build of 2026-12-16: the reference now comes from the APP lines, and a typed one is accepted only until the
    year has an approved APP in ATLAS.
18. **Document routing (PL-55):** which offices must log receipt? Is the Cashier's Office the first entry point for every
    claim? Should *Too long* count working days, and after how many (3 calendar days now)?

## Gaps found by the 2026-11-29 council

The cross-reference review (`../../2026-11-cbsua-matrix-review/README.md`) found these issues on no row. They are recorded
here or as a note on the closest row; CBSUA's IDs are unchanged.

| Gap | Recorded at | Next step |
|---|---|---|
| **Storage gate**: one JSON file of 66 collections; the Finance rollback covers only `fin*` collections, so a failed receipt step can leave an order of payment marked paid. | The note under "What this does not change" | `node:sqlite`, one transaction across modules (order of work, step 2). |
| **Separation of duties in code**: administrators still hold every transactional permission (approve their own requisitions, cancel any O.R., delete a finalised payroll); no second person finalises payroll. | PL-118 (no administrator O.R. cancellation) | The gates, before real data. |
| **Audit logs trimmed** at 30,000 entries (Finance) and 20,000 (Academic); override reasons would be lost within a term. | — | Append-only, uncapped logs with the storage move. |
| **Receivables**: assessments, the FHE billing and sponsor grants are not booked; no refunds. | PL-103; UIS-PL-26, UIS-PL-28 | Question 16, then the term summary JEV and the Schedule of AR. |
| **Collections controls**: online payments through Cash–Collecting Officers; RCD and deposit entries posted by the cashier with no Accounting review; O.R. dates not checked against the serial order; "Paid outside ATLAS" O.R.s not verified. | PL-103, PL-118; UIS-PL-38, UIS-PL-51 | Collections hardening, about 3 weeks (order of work, step 4). |
| **Year-end NCA reversion** (Fund 01) is not built. Since 2026-12-16 an expired NCA's unused cash is no longer paid out (PL-56). | PL-56 | With the year-end closing (PL-82). |
| **Procurement under RA 12009**: no row cited the new law. | PL-05, PL-27; themes 6 and 7 | The procurement wave, in four steps. |

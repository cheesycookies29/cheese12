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
and Document circulation (`server/forms.js`). Paths below are relative to `lms/`.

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
| PL-02 | Accounts | Control panels for tax codes, bank accounts, fund categories and access rights | Configurable | Control panel → Taxes & rules, Banks & fees, Funds & offices, Users (`PUT /api/finance/settings`); Admin → Roles & permissions | Already set by an admin. Funds under each cluster: see theme 4 | — |
| PL-03 | Budget | Link approved budget object codes to the BUS and to transactions that are not procurement | Partly | `finance-budget.js` `obligationFields`: each ORS/BURS line is charged to an allotment (fund, PAP, class) with an object code of that class; an ORS can be made without a PO | Optional line-item budget: allotments broken down by UACS object code, with Box B checking the object code's balance when the school turns it on | M |
| PL-04 | Budget | Bring the APP/PPMP into budget realignment and tracking | Missing | No PPMP or APP anywhere in `finance-supply.js` | PPMP per office and APP per year as versioned documents, a PPMP vs allotment vs obligation view, and realignment recorded as an allotment modification | L |
| PL-05 | Procurement | Full pipeline: PR → RFQ → Abstract → Resolution → PO → Inspection → Receipt | Partly | `finance-supply.js`: PR → PO (optional abstract of quotations inside the PO) → ORS → IAR (stock, property, payable) | Add the RFQ, the abstract as its own document, and the BAC resolution / notice of award before the PO. Make the stages a route per mode of procurement (theme 7). Stages and modes per RA 12009 (the New Government Procurement Act) and its IRR | L |
| PL-06 | Disbursement | Make the voucher, check and entry from the ORS | Has | `finance-cash.js` `dvFields` (charges to ORS lines), `payDv` (JEV in CKDJ or CDJ). A fix pending: a voucher charges the obligation's lines in order, so on a PO with several object codes a partial delivery can be charged to another code's line | Nothing to build as asked; the fix pending charges each delivery to its own object code | — |
| PL-07 | Integration | JEVs generated automatically from HRIS payroll runs | Has | `server/hris-finance.js`: a finalized run makes the ORS/BURS, then the payroll DV (its JEV is posted on payment), then the remittance DVs. Fixes pending in how payroll deductions are remitted and carried: fund 01's BIR share is paid by ADA instead of by TRA; job-order and contract-of-service taxes are booked as compensation tax; payroll payables are kept on the payroll card's subsidiary ledger instead of each agency's | Nothing to build as asked; the fixes pending above; see PL-104 for the review screen | — |
| PL-08 | Budget control | Real-time tracking, alerts and hard limits on each office's budget | Partly | Box B refuses anything over the allotment's balance (`/obligations/:id/obligate`) and, once the allotment is distributed to the offices, over the requesting office's balance (PL-12, 2026-12-16); dashboard shows use by class. Fixes pending: an obligation dated in a closed month is accepted, and an obligation can be reduced below a delivery already accepted | Alert thresholds (e.g. 80%, 95%) per office and allotment, sent through the bell (`server/notifications.js`) | S |
| PL-09 | Approval | Multi-stage approval of PRs, POs and DVs before the obligation is final | Partly | PR approved by the approving officer, never the requester; PO approved only after its ORS is obligated; DV Boxes A–E with separation of duties | Configurable approval steps per document type (e.g. head of office → VP → President, by amount), added in front of the fixed legal boxes (theme 7) | L |
| PL-10 | Numbering | Dynamic series and formats for BUR/ORS, with allocation across several funds | Partly | Control panel → Signatories → Document numbering (`DEFAULT_NUMBERING.ors`; tokens {F} {YYYY} {MM} {N4}); one fund per ORS | Separate `ors` and `burs` series, a reset period (theme 1), and a request charged to several funds split into one ORS/BURS per fund | M |
| PL-11 | Fund setup | Fee types under each kind of fund | Configurable | Control panel → Banks & fees: each fee has a fund, a revenue account and a default amount | Already set by an admin. Grouping the list by fund and adding a fee category lookup would help | S |
| PL-12 | Budget allocation | Distribute the budget to each office | Has | **Budget by office** (2026-12-16): Finance → Budget & allotments → **By office** allocates each allotment to the offices (the Control panel's responsibility centers), moves an office's unused balance to another office or back, and keeps every allocation and move with who recorded it (`finAllocations`, `POST /api/finance/allocations`). The shares never exceed the allotment. Once an allotment is distributed, Box B and a positive adjustment also check the requesting office's balance and refuse beyond it; the request must name its office (`checkOffice` in `finance-budget.js`). The ORS shows the office's allocation, and the allotment list on a new request shows the office's balance. Budget Officer guide → Distribute an allotment to the offices | Nothing as asked. Not built: linking users to their office (so an office sees only its own share) and the office hierarchy (PL-19); alerts at 80% or 95% are PL-08 | — |
| PL-13 | Budget reports | Include the Fund/Resource Allocation (FRA) | Partly | **FRA** (2026-12-16): Finance → Budget reports → **FRA**: each office's allocation of the year's allotments by fund, PAP and class, its obligations, balance and share used, with office totals, the part not allocated and a summary by class; Print (Prepared by: Budget Officer; Approved by: head of agency) and CSV (`GET /api/finance/budget/fra`). Budget Officer guide → Prepare the budget reports | Match the layout, columns and signatories to CBSUA's sample FRA (asked for; not yet received) | S |
| PL-14 | Budget reports | BFARs: FAR No. 1, 1-A, 2 and 2-A | Partly | Budget reports: SAAODB (FAR No. 1), RAOD, FAR No. 3, SCBAA (`finance-budget.js`) | FAR 1-A (by object of expenditure), FAR 2 and 2-A (off-budget funds: IGF, BRF), from the same data, with Excel export in DBM's layout | M |
| PL-15 | Obligation | One ORS/BURS covering payroll, several PAPs and several UACS codes | Partly (2026-11-30) | Each ORS line has its own allotment (so its own PAP) and object code. The payroll ORS from `hris-finance.js` uses one fund per run (`:172`) and one allotment per expense class (`:174`), so a payroll across several PAPs or plantilla funds is not split | Split the payroll ORS by the plantilla item's fund and PAP: the build is HRIS PL-045 | (in HRIS PL-045) |
| PL-16 | Budget setup | Remove the Tier and Quantity fields | Has | The appropriation and allotment forms (`views/budget.js`) have no tier or quantity fields | Nothing to build | — |
| PL-17 | Budget setup | Monthly fields default to zero | Not ATLAS | A habit of the other vendor's entry screen. ATLAS has no monthly breakdown (no monthly disbursement or cash program); the real need is that program (PL-12, PL-13) (council 2026-12-09: Missing → Not ATLAS) | If a monthly program is added, blanks count as 0 and the months must add up to the allotment | S after a monthly disbursement program (BED 3, M) |
| PL-18 | Numbering | Separate transaction numbers per fund | Partly | {F} runs a separate serial per fund for JEV, ORS/BURS, DV, RCD and LDDAP (`fx.nextNo`). PR, PO, IAR, RIS and property numbers are not given the fund, so {F} prints blank in them | Pass the fund to every `nextNo` call, so the admin can put {F} in any series | S |
| PL-19 | BUS | The BUS should use the Division, not default to the Unit/Office | Partly | Offices are one flat list (`settings.offices`); the ORS office is optional and not defaulted | Office hierarchy (division → unit) and a setting for which level each document asks for and prints | S |
| PL-20 | Obligation | Separate serial numbers for BURS and ORS | Partly | One `ors` format for both. With {F}, ORS (fund 01) and BURS (the other funds) never share a serial; without {F} they do | Add a separate `burs` numbering key, defaulting to the same format | S |
| PL-21 | Budget | Fix the spelling of "Operations" | Not ATLAS | A label in the vendor's system; ATLAS has no "Internal Operation Budget" screen | Nothing to build | — |
| PL-22 | PPMP | PPMP in Indicative, Amended and Supplemental versions | Missing | None | PPMP document with a version type (Indicative, Final, Amended, Supplemental) and its history; one current version per office and year (theme 6) | L |
| PL-23 | PPMP | The "Checked by" signatory is fixed to one person; it should be the current Procurement Officer | Partly | Signatories are role keys with a typed name (Control panel → Signatories); there is no Procurement Officer or BAC key; documents keep who actually signed | Signatory slots resolved when printed to whoever holds the role, then frozen on the document once it is signed (theme 2) | S |
| PL-24 | APP | APP in Indicative, Amended and Supplemental versions | Missing | None | The same versioning as the PPMP | M |
| PL-25 | APP | Simpler APP updating | Missing | None | APP consolidated from the approved PPMPs and changed by amendment, not retyped | M |
| PL-26 | APP | CSE prices updated every year | Missing | Stock items have no price list (`itemFields`) | Yearly price list for common-use supplies and equipment, imported by CSV, used as the default unit cost in the PPMP and PR | M |
| PL-27 | PR | A PR can be created without an APP | Has (owner decision 3) | Since 2026-12-09 a PR cannot be submitted without its **APP reference** (its line in the approved APP, e.g. "APP 2027, item 14"), and a PO made without a PR, or from a PR without one, must cite it too (`finance-supply.js` `needAppRef`). There is no switch to turn it off. It prints on the PR and the PO. The reference is typed and not checked against an APP (ATLAS has none until PL-04): it is a declaration the approver reads. Guides: Supply officer, Approving officer, Employee | The typed reference stays until procurement planning is built; then PR lines are picked from the PPMP/APP (PL-28, PL-119) | — (then in the PPMP wave) |
| PL-28 | PR | A PR can be created once a PPMP exists | Missing | No PPMP | PR lines picked from the office's PPMP (PL-119) | M |
| PL-29 | RFQ | Supplier name not required on the RFQ | Missing | No RFQ | RFQ document sent to many suppliers, with no supplier required; quotes recorded against it (PL-05) | S |
| PL-30 | PO | Supplier name should be blank | Partly | The PO form starts with no supplier, but saving needs one (`fx.card(body.supplierId)`) | Ask what is meant: blank on the printed form, or a draft PO before the award? A draft can be allowed without a supplier, but an approved PO must name one | S |
| PL-31 | Check register | Check number and net amount generated automatically | Partly | Net is computed (gross − taxes − deductions). The check number is typed at payment and checked for duplicates (`/dvs/:id/pay`) | Check booklets per bank account as accountable forms, like O.R. booklets: the next number offered automatically, spoiled numbers kept | M |
| PL-32 | Releasing | Do not require an ID attachment for releasing | Has | Box E records who received, the date and the O.R. no.; no ID asked (`/dvs/:id/receipt`) | Nothing to build | — |
| PL-33 | Check register | Statuses: Preparation, Approval, Releasing, Cancelled | Partly | DV statuses are Draft, Certified, Approved, Paid, Cancelled (`DV_STATUS`); release is Box E | A check record with its own status list: labels the school sets, mapped to fixed internal states (theme 5) | M |
| PL-34 | Cancelled checks | Revise the format to the sample | Partly (2026-11-30) | CBSUA asked for a cancelled-checks **report** in its format; there is none. Voided checks stay on the DV (`d.voided`): Finance → Disbursement vouchers → the DV → **Void payment**. The Request and Notice of Check Cancellation (T-22, already listed in Document circulation) are PL-35's form, not this report | A Cancelled checks report to CBSUA's sample (theme 3), in the cashier's register pack with the RCI, the RAAF for checks and the unreleased checks report | S |
| PL-35 | Cancelled checks | Add "Request for Check Cancellation" and "Notice of Check Cancellation" | Configurable (2026-11-29, Document circulation) | Finance → System → Document circulation (**Upload the file** on the T-22 row, already listed) and Finance → Forms & downloads (download) for the Request and the Notice of Check Cancellation (CBSUA-T-22). Voiding a check is one step by the accountant, with a required reason (`POST /api/finance/dvs/:id/void-payment`). The void is one step by the accountant: there is no cashier request, so no separation of duties yet. | Owner decision 2026-11-29: as in the ERP, the CBSUA admin uploads this form in Document circulation (the document catalog) and users download it from Forms & downloads and print it; ATLAS builds no template for it for now. Later, if wanted: two steps on the check (the cashier requests, the accountant approves, the notice prints) as statuses (themes 5 and 7). | — (later: M) |
| PL-36 | Issued checks | Report daily, monthly and yearly | Missing | No Report of Checks Issued (GAM App. 35) | RCI per bank account and fund, with a period picker (day, month, year) and Excel export (theme 3) | M |
| PL-37 | Issued checks | Signatory is the immediate head of office | Missing | Reports print fixed keys (accountant, head of agency) | Add the head of office as a **"Noted by" slot only**, never in place of the certifying officer the form names (owner decision, 2026-12-12). The name comes from the office's Head (Control panel → offices already has a Head column) and is kept as it was at signing (theme 2) | S |
| PL-38 | Issued checks | Report numbers as Year/Month/Series, starting at 001 and reset each year | Partly | The tokens exist, but any {MM} makes a series restart every month (the `fx.nextNo` key); reports have no numbers | A reset period separate from the format (never, yearly, monthly), so `{YYYY}-{MM}-{N3}` can run all year; numbering for reports as well as documents (theme 1) | S |
| PL-39 | Issued ADA | Report daily, monthly and yearly | Partly | LDDAP-ADA lists per fund; no Report of ADA Issued (App. 13) | Report of ADA Issued with the same period picker as PL-36 | M |
| PL-40 | Issued ADA | Default series as Year/Month/Series, reset to 001 each year | Partly | Same as PL-38 | Same as PL-38 | (in PL-38) |
| PL-41 | Issued ADA | Signatory is the immediate head of office | Missing | Same as PL-37 | Same as PL-37 | (in PL-37) |
| PL-42 | ADA preparation | No ADA preparation for Funds 161 and 164 (mode of payment) | Partly | The ADA mode works in any fund cluster in use, with one LDDAP-ADA per cluster. But funds are only the seven fixed GAM clusters (`FUND_CLUSTERS`), so CBSUA's 161/164 have no place | Funds under each cluster: code (e.g. 161, 164), name, campus, bank account and allowed modes of payment (theme 4) | M |
| PL-43 | ADA preparation | ADA status should only be "Preparation" | Partly | ADA vouchers go Draft → Certified → Approved → Paid on an LDDAP | Ask what "Preparation" covers. Then set the status labels per document (theme 5) | S |
| PL-44 | Checks on hand | Retitle as "Monthly Report of Accountability for Accountable Forms (RAAF)" | Partly | The RAAF covers O.R. booklets only (Accountable forms screen) | Checks become accountable forms in the RAAF (App. 67), by fund and month | M |
| PL-45 | Checks on hand | Generate it monthly | Partly | The booklet list has no period | Month picker showing beginning balance, received, issued and ending, per form type | S |
| PL-46 | Checks on hand | Signatory is the immediate head of office | Missing | Same as PL-37 | Same as PL-37 | (in PL-37) |
| PL-47 | ACIC | Remove the ACIC No. | Missing | No ACIC (App. 39) | ACIC per MDS bank account, from a template where optional columns can be switched off. Prescribed columns stay unless COA agrees (theme 3) | M |
| PL-48 | ACIC | Remove the allocation number | Missing | No ACIC | A column switch in the ACIC template, only with the COA auditor's and the bank's written agreement (as PL-47) | S |
| PL-49 | ACIC | Remove "Received by", "Verified by" and "Posted by" | Missing | No ACIC | A configurable signature block on the template, only with the COA auditor's and the bank's written agreement (as PL-47) | S |
| PL-50 | ACIC | Remove the object code column | Missing | No ACIC | A column switch in the template, only with the COA auditor's and the bank's written agreement (as PL-47) | S |
| PL-51 | ACIC | Applies only to DBP bank accounts | Missing | Bank accounts have no type (`bankAccounts`: name, number, fund, ledger account) | A flag on each bank account (government servicing bank / MDS, or commercial) that decides which reports include it | S |
| PL-52 | Disbursed checks | Rename as "Unreleased Checks" | Has | **Unreleased checks** (2026-12-09): the checks paid but not yet received by the payee (no Box E receipt) as of a date, with the days out and the ones over six months marked stale; per-fund totals and CSV (`GET /api/finance/unreleased-checks`). Print on this screen is being fixed: use CSV, or the browser's print (Ctrl+P), meanwhile. Cashier guide → List the checks not yet released | Nothing | — |
| PL-53 | Unreleased checks | Generate it yearly | Has | The same screen picks the year the checks were issued (or all years) and the as-of date, e.g. 31 December, for the yearly report (2026-12-09), as CSV, or the browser's print (Ctrl+P) until the Print button is fixed. A fix pending: a check voided after the as-of date drops out of the report, so run the yearly report before voiding that year's stale checks | Nothing as asked; the fix pending keeps a check voided later in an earlier as-of report | — |
| PL-54 | Report of Disbursement | Monthly Report of Disbursement for Fund 101/GAA | Missing | Only the CKDJ/CDJ journal lists | Monthly Report of Disbursements (FAR No. 4, App. 23) per fund | M |
| PL-55 | Cashier receiving | Record the date and time the Cashier's Office receives documents | Missing | Timestamps only for preparing, certifying, approving and paying (`certifiedBy.at`, `approvedBy.at`) | Routing log: "received by" an office, with date and time, at each step; shown on the DV and in a tracking report (theme 7) | M |
| PL-56 | ADA preparation | ADA for Fund 101 | Has | Fund 01 ADA through the MDS and the LDDAP-ADA. NCA validity is not yet enforced, and unused NCA does not lapse at year-end (a fix pending; see "Year-end NCA reversion" under Gaps) | Nothing to build as asked | — |
| PL-57 | Authority to Debit/Credit | Authority to Debit/Credit Account for Funds 163 and 164 (two campuses) | Partly | ADA payments from the bank accounts of funds other than 01; only the LDDAP-ADA prints; no campus books (FINANCE-PLAN §4) | Funds per campus (PL-42), and a printed Authority to Debit/Credit Account for commercial bank accounts in the bank's format | M |
| PL-58 | List pages | Load records with a default status, and fetch again when the filter changes | Partly | Lists open on a default tab (DVs "For certification", JEVs "Posted and drafts"); the filter dropdowns still need **Find** or **Show** | Submit the filter form when a dropdown changes (`public/js/finance/views/*`) | S |
| PL-59 | Home page | The home page is blank after sign-in; add a dashboard | Has | Finance dashboard (`views/dashboard.js`): cash by fund, budget use, collections, "Waiting for you" | Nothing to build | — |
| PL-60 | Control panel > Employee | Duplicate employee records; no check for an existing email or name | Not ATLAS | Safeguards: usernames are unique (`validateUserFields`), so are employee numbers (`server/hris.js`); one account per employee; cards are unique by name and TIN; applicant sign-up and student registration never create a second account for an email already in use. Accounts made by an administrator or HR, and employee records, are not checked for the same email or name. ATLAS also creates duplicates itself: a former employee who signs up as an applicant becomes a second record (HRIS PL-005) | Warn on the same email, or the same name and birth date, when creating an employee or account; a duplicates report for the import | (in HRIS PL-005) |
| PL-61 | Control panel > User accounts | Test accounts with disposable emails, one an admin, in production | Not ATLAS | Demo records are flagged (`demo: true`, `example.edu`) and removed in one step (`DELETE /api/admin/demo`); only administrators create Finance accounts | A configurable list of blocked email domains, and a list of accounts that have never signed in | S |
| PL-62 | Accounts > Setup | Purpose of the setup screen unclear; cannot add or delete | Not ATLAS | Each Control panel tab is explained in `docs/guides/accountant.md` | Nothing to build | — |
| PL-63 | Accounts > Transaction No. | JEV series per journal type within each fund | Partly | The JEV format has {F} but no journal token | A {J} token (GJ, CRJ, CDJ, CKDJ, ADA), so the series runs per fund and journal (theme 1) | S |
| PL-64 | Accounts > Transaction No. | Journal summaries also numbered per fund | Partly | Journals are listed and filtered per fund and journal, but not numbered as summaries | The same {J} token for numbered journal summaries (PL-120) | S |
| PL-65 | Chart of accounts | Delete accounts that are unused and have no balance | Partly | Accounts can be switched off: a switched-off account leaves the pick lists and refuses postings. They cannot be deleted; default accounts are added back on update (`mergeChart`) (council 2026-12-09: Missing → Partly) | Partly declined (as the council's decline note): accounts with balances or use are deactivated, never deleted; added accounts never posted to can be hidden from the lists; default accounts are hidden, not removed | S |
| PL-66 | Chart of accounts | Inactivate an account only when it has no balance | Partly | Switching off is refused only for the accounts the modules post to (`PUT /api/finance/accounts/:code`) | Also refuse it while the account has a balance in any fund | S |
| PL-67 | Chart of accounts | Show header and sub-header accounts in another colour | Partly | A flat list of 8-digit accounts; the groups come from the code (`GROUPS`, `MAJOR`) | Shaded heading rows for group, major group and sub-major group | S |
| PL-68 | Chart of accounts | Account types: Class, Header, Sub-Header, Detail; drop "Detail Cash" | Has | No account-type dropdown: the level comes from the code, and only detail accounts take entries | Nothing to build (heading rows: PL-67) | — |
| PL-69 | Beginning balance | One beginning balance per fund; the "New" button disappeared | Has | Beginning balances are opening JEVs dated January 1 in Journal entries, in any fund, with no limit. The `'opening'` source kind is accepted (`server/finance.js:678`), but nothing creates it | A labelled "Beginning balance" source on the JEV (still to build) and the CSV import from PL-01 | — (go-live: S) |
| PL-70 | Beginning balance | Subsidiary ledger button for beginning balance accounts | Has | JEV lines take a card, which makes the subsidiary ledger | Nothing to build | — |
| PL-71 | Beginning balance | Restore a cancelled beginning balance to "For Posting" for editing | Partly | Drafts stay editable until posted; a posted entry is reversed and never reopened (GAM) | "Copy as a new draft" from a reversed entry, so no amount is retyped | S |
| PL-72 | All modules | "Company" filled in automatically | Has | Entity name from the Control panel (blank uses the school's name), on every form | Nothing to build | — |
| PL-73 | JEV | Unit/Office and Division not mandatory | Has | The office is optional on JEV lines (`manualFields`) | Nothing to build | — |
| PL-74 | JEV | Journal types: add "Advice to Debit Account", remove "Purchase" and "Sales" | Partly | Four fixed journals (`JOURNALS`: GJ, CRJ, CDJ, CKDJ); ADA payments post to the CDJ | The journal list as a lookup tied to the GAM books, with an ADA journal and a journal chosen per source (theme 5) | S |
| PL-75 | JEV | Fund list: add Business Related Fund, drop Trust Receipts | Configurable | Control panel → Funds & offices switches clusters 01–07 on and off; a cluster in use cannot be removed | Already set by an admin | — |
| PL-76 | JEV | The Subsidiary Ledger button does not work | Not ATLAS | ATLAS keeps a subsidiary ledger on each card (Card file) | Nothing to build | — |
| PL-77 | JEV | Cancel does not work on posted JEVs | Not ATLAS | ATLAS reverses a posted manual JEV with an opposite entry; module entries are undone in their module where it has a cancel (vouchers, receipts); the IAR, NCA, RCD, deposit, liquidation, remittance, RSMI, count and depreciation have none yet (a fix pending) | Nothing to build for the vendor's bug | — |
| PL-78 | JEV | Restore cancelled JEVs to "For Posting" for editing | Partly | Same as PL-71 | Same as PL-71 | (in PL-71) |
| PL-79 | JEV | Delete button for cancelled JEVs | Partly | Drafts can be deleted; posted and reversed entries stay on the books | Do not build for posted entries: COA keeps them | — |
| PL-80 | JEV | JEVs from a liquidation still editable before posting | Partly | The accountant enters the liquidation's lines, but saving posts the JEV at once (`POST /api/finance/liquidations`), and the liquidation cannot be undone once saved | An option to save a liquidation as a draft JEV, posted after review | S |
| PL-81 | Closing entries | Accounts cannot be added in "New Transaction" | Not ATLAS | ATLAS makes the year-end closing entry itself, once per fund (`POST /api/finance/closing`) | Nothing to build | — |
| PL-82 | Closing entries | Load all income and expense accounts with their balances | Has | The closing entry takes every revenue and expense balance automatically. A fix pending: reversing a closing entry is not yet left out of the performance statement and the re-close, so that year's revenue and expenses count twice | GAM closes through Revenue and Expense Summary (30301010), then to Accumulated Surplus/(Deficit); today the closing entry goes straight to surplus (`server/finance.js:422`): build the two-step close | S |
| PL-83 | Book of accounts | Unclear; should list the General, Cash Receipts, Cash Disbursement, Check Disbursement and ADA journals | Partly | Journal entries filters the four journals; there are no printed books in the GAM column layout | Printable books of accounts (App. 1–4) per fund and month, and the ADA Disbursement Journal (App. 52) | M |
| PL-84 | Bank reconciliation | Nowhere to enter bank statements, balances or transactions; saving fails | Partly | Book balance, statement balance and cleared book items are ticked; deposits in transit and outstanding checks are computed; saved per account, fund and month (`/api/finance/bank-recon`) | Add bank-side items (charges, interest, credits not in the books) and the printed BRS: App. 80 (MDS accounts) and App. 81 (AGDB accounts). The save failure is the vendor's bug | M |
| PL-85 | Bank reconciliation | Upload statements, pull JEVs, match, find reconciling items, attach documents, compute the adjusted balance | Partly | Cash-in-bank lines are pulled from JEVs and ticked by hand; the adjusted balance is computed | Statement import (CSV), automatic matching by amount, check no. and date, a list of reconciling items, the statement attached, and a draft adjusting JEV | L |
| PL-86 | Journal reports | All journal reports under one button with a dropdown | Has | Journal entries is one screen with a Journal dropdown | Nothing to build | — |
| PL-87 | General ledger | Running balance after each movement | Has | Ledgers: balance forward and a running balance (`/api/finance/ledger/:code`) | Nothing to build | — |
| PL-88 | Account transactions | Summary of transactions per account (e.g. Due to BIR) | Has | Ledgers: pick an account, fund and period; CSV export | Nothing to build | — |
| PL-89 | Subsidiary ledger | Running balance after each movement | Has | Card ledgers with a running balance (`GET /api/finance/cards/:id`). A fix pending: payroll payables are not yet carried on the agencies' cards, so those ledgers do not tie to the control accounts | Nothing to build as asked | — |
| PL-90 | Subsidiary ledger | Pick the account first, then only the names under it | Partly | The subsidiary ledger opens from the card (name first) | Subsidiary ledger by account: pick it, see the cards with balances, open one | S |
| PL-91 | Summary of fixed assets | Belongs under the Supply Office | Has | Property, Depreciation and Property reports are in the supply officer's Property section | Nothing to build | — |
| PL-92 | Financial statements | Retitle as "Statement of Changes in Net Assets/Equity" | Missing | ATLAS has no SCNA/E yet | Build it with the PPSAS title (PL-94) | M |
| PL-93 | Financial statements | All statements under one button with a dropdown | Partly | One screen shows Position and Performance side by side | A statement picker on the same screen for all of them | S |
| PL-94 | Financial statements | Add the Statement of Cash Flows and the Notes | Missing | FINANCE-PLAN §4 lists both as not built | Statement of Cash Flows (direct method) from cash lines, with an activity mapping per account and source the school can set; SCNA/E; Notes as an editable template filled with schedules | L |
| PL-95 | Statements / Trial balance | Formats should follow the office's existing reports | Partly | Formats follow PPSAS/GAM, per fund or combined | Report templates (headings, columns, prior-year comparison, signatories) built from CBSUA's samples (theme 3) | M |
| PL-96 | Cash Disbursement Journal | Liquidations of SDO and payroll advances belong in the CDJ, with the summary for posting | Partly | Liquidations post to the GJ (`finance-cash.js`); payroll payments to the CKDJ/CDJ | SDO and payroll-advance liquidations (Report of Cash Disbursements, App. 41) post to the CDJ; travel liquidations (Liquidation Report, App. 44) stay in the GJ; a monthly summary for posting to the GL. Question 14 asks COA only to confirm | S |
| PL-97 | Budget vs Actual | Belongs under the Budget Office | Has | The SCBAA is in Budget reports | Nothing to build | — |
| PL-98 | Liquidation | All account titles selectable when posting | Partly | Lines are limited to the object codes on the advance's ORS (budget control) | Allow other expense codes of the same allotment class, with an ORS adjustment prompted. Keep the check. ATLAS also prepares the object-code NORSA/NBURSA (App. 12/15) for the Budget Officer, so the RAOD/RBUD by object code agree with the ledger | M |
| PL-99 | BUS | BUS should be the ORS for Regular Agency Fund and the BURS for IGF | Has | `obligationForm`: fund 01 → ORS, every other fund → BURS | Nothing to build | — |
| PL-100 | BUS / DV | One BUS/ORS, many DVs for staggered payment, never above the obligation | Has | Charges per ORS line; vouchers not yet paid are counted (`pendingByLine`). A fix pending: a delivery is charged to the obligation's lines in order, not to its own object code (as PL-06) | Nothing to build as asked | — |
| PL-101 | BUS / DV | Expense accounts debited from the BUS are only suggestions the preparer can replace | Partly | Debits come from the ORS lines (Accounts Payable for a PO) and cannot be changed | The DV preparer may change the debit within the same allotment class, with the ORS line still charged and the change shown at Box C. ATLAS also prepares the object-code NORSA/NBURSA (App. 12/15) for the Budget Officer, so the RAOD/RBUD by object code agree with the ledger | M |
| PL-102 | JEV integration | Link the depreciation schedule, NOD summary and RSMI summary to JEV creation | Partly | The depreciation run and the RSMI post their JEVs (`finance-supply.js`); the IAR posts the delivery; there is no NOD. A fix pending: the RSMI and the physical count post to the fund picked on screen, as stock carries no fund | A NOD document before the IAR (PL-114), in the procurement pipeline wave | M |
| PL-103 | JEV integration | UIS assessment and collection of student fees into JEVs | Partly | Collections: O.R.s → RCD → CRJ entry. Since 2026-11-29 Academic assesses each student from an approved fee schedule whose lines are Finance revenue items (Control panel → Banks & fees); the registrar issues an order of payment; the cashier's O.R. on it (Finance → Revenue → Orders of payment) credits each line's revenue account, and the RCD posts the CRJ. Assessments post nothing to the books: no receivable from students, and the free higher education share billed to UniFAST is not recorded as due from CHED. **Also open (2026-11-30):** online collections debit Cash–Collecting Officers and need a deposit slip, where e-collections land in the bank; there are no refunds (an over-payment after a re-assessment, a cancelled paid document request); the FHE billing CSV is recomputed from current assessments, not frozen; grants that reduce fees are never billed to the sponsor (LGU, private) | First the Chief Accountant and the COA auditor decide whether student fees are recorded at assessment (accrual, PPSAS) or on collection (question 16). On accrual: one term summary JEV per fund and campus at assessment (Dr Accounts Receivable for the students' share, Dr Due from NGAs for the CHED/UniFAST FHE share, Dr Due from LGUs for LGU grants; Cr School Fees), the O.R. crediting the receivable, and a Schedule of Accounts Receivable (App. 55) tied to the ledger. Either way: a numbered, frozen UniFAST billing per term and campus, matched per student to UniFAST's payment (UIS-PL-26); sponsor receivables (UIS-PL-28); refunds by DV linked to the O.R. | M + S |
| PL-104 | JEV integration | View the payroll details behind the automated entry and adjust it | Partly | Payroll ORS and DVs carry the General Payroll id in their particulars; a draft DV can be edited | A link from the voucher to the payroll register in People, and a review step before it is submitted | S |
| PL-105 | Disbursement > BIR 1600 | Retitle as "Alphalist of Taxes Withheld", listing every tax to remit | Partly | Taxes withheld: monthly summary by fund and ATC, quarterly alphalist of payees, BIR 2307 (`/api/finance/taxes*`). Payroll tax is a voucher deduction, so it is not on these lists. The job-order and contract-of-service EWT and percentage tax are booked as compensation tax, so they are missing from the 2307 and the alphalist too (a fix pending). HRIS PL-009 is the same alphalist | A monthly Alphalist of Taxes Withheld per payee and ATC, including compensation tax from payroll | (in HRIS PL-009) |
| PL-106 | All reports | All signatories in uppercase | Partly | Printed forms show signatory names in capitals (`.f-sign .f-line` in `public/css/finance.css`); the signature rows on report screens do not | Same style on report signature rows, as a template setting | S |
| PL-107 | Control panel > setup screens | Setup screens accept duplicate active records and invalid values | Not ATLAS | ATLAS refuses duplicate codes for offices, PAPs, ATCs and stock numbers (`codeList`, `itemFields`); units of measure are free text | Lookup lists (units, delivery terms) with unique active values and checked numbers (theme 5) | S |
| PL-108 | Employee data from HRIS | Names in inconsistent capitalization | Not ATLAS | Names are stored as typed (`validateUserFields`); nothing standardizes them | Optional name normalization on entry and import, keeping particles such as "de la" | S |
| PL-109 | Semi-expendable property | IIRUSP missing | Missing | Disposal is in two steps since 2026-12-09: reported on an IIRUP number with the inspector, then approved by another person before it comes off the books. Nothing prints, and semi-expendable items take the same IIRUP number, where COA Circular 2022-004 prescribes the IIRUSP | IIRUSP print (COA Circular 2022-004) from the disposal data, several items per report | S |
| PL-110 | Semi-expendable property | RegSPI missing | Missing | ICS issues are only in each item's history | Register from the ICS issues, per fund and period | S |
| PL-111 | Semi-expendable property | RSPI missing | Missing | Same data as PL-110, no report | RSPI per month from the ICS issues | S |
| PL-112 | Equipment / semi-expendable | Return slip missing | Configurable (2026-11-29, Document circulation) | Finance → System → Document circulation (upload) and Finance → Forms & downloads (download) for the return slip (CBSUA-T-33). A return is recorded with its condition (`POST /api/finance/property/:id/return`); nothing prints. | Owner decision 2026-11-29: as in the ERP, the CBSUA admin uploads this form in Document circulation (the document catalog) and users download it from Forms & downloads and print it; ATLAS builds no template for it for now. Later, if wanted: a printed return slip with its own number series. | — (later: S) |
| PL-113 | Procurement records | SMO access to the approved PPMP, PR, FRA, PO and Job Order | Partly | The Supply & Property Officer sees PRs and POs; PPMP, FRA and JO do not exist | Add those documents (a JO as a PO for services) and give access through the Roles & permissions editor | M |
| PL-114 | IAR | NOD first, then the IAR by the Inspection Committee and/or SMO | Partly | The supply officer makes the IAR and types the inspector's name (`POST /api/finance/iars`) | A NOD record; an inspection permission so the committee signs the inspection part while the SMO accepts; who does which is a setting | M |
| PL-115 | PO/JO → NOD → IAR | The PO/JO is the main reference; its details flow into the NOD and IAR | Partly | IAR lines come from the PO | The NOD carries the PO lines too | S |
| PL-116 | Project coordination | The provider assigns a representative to work with each office | Not ATLAS | About the provider, not the software. ATLAS can support it: a settings export/import with preview, change history with undo (`server/config.js`), and the in-app guides | Working method: a focal person per office, sign-off on each configured form, the configuration exported and versioned | — |
| PL-117 | Attachments / routing | Uploaded attachments do not follow the document to the next office | Missing | Finance documents take no attachments; uploads exist elsewhere in ATLAS (`server/files.js`, ATLAS Documents) | Attachments on PR, PO, IAR, ORS, DV and liquidations, kept on the document and seen at every step; a configurable checklist of required attachments per transaction type at Box C | M |
| PL-118 | Collections and receipts | Not presented at the rollout | Has | Revenue: O.R. booklets, receipts, RCD and deposit, RAAF (`finance-cash.js`); since 2026-11-29 also **Orders of payment** from students' assessments, received by the cashier, who issues the O.R. from them (Finance → Revenue → Orders of payment, `views/orders.js`), and the **Fee schedules** the accountant approves (Finance → Revenue → Fee schedules) | Demo it to the Accounting Office and the Cashier's Office after the collections hardening: online payments straight to Cash in Bank; Accounting reviews the RCD and deposit entries the cashier posts; no administrator O.R. cancellation; O.R. dates checked against the booklet's serial order; "Paid outside ATLAS" O.R.s checked against Finance's receipts; a receipt to a student counted against the student's open order of payment; one O.R. serial check across booklets. The Chief Accountant designates in writing who issues orders of payment (GAM App. 28) | S |
| PL-119 | PPMP > PR | No control stopping a PR from going over the office's PPMP | Missing | No PPMP | Check each PR line against the PPMP balance per item and **block** a PR that goes over it (owner decision, 2026-12-12: block, with no warn or off setting; the way out is an approved PPMP or APP amendment) | M |
| PL-120 | JEV | Daily consolidation of JEVs not demonstrated | Partly | One JEV per RCD (collections), per paid DV, per RSMI and per depreciation run | An optional daily summary JEV per fund and journal (e.g. one day's checks), keeping the detail per document. Confirm with COA first | M |

### Counts

| Tab | Has | Configurable | Partly | Missing | Not ATLAS | Total |
|---|---|---|---|---|---|---|
| Finance (FMIS) | 26 | 5 | 53 | 25 | 11 | 120 |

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

**The Finance Control panel** (`views/control.js`, `PUT /api/finance/settings`) sets:
- entity, fiscal year, fund clusters, offices (code, name, head) and PAPs;
- bank accounts and fees;
- six signatories (name and title);
- the formats of 15 document number series;
- the ATC table;
- thresholds, deadlines and period locks.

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

**Today:** six fixed keys (head, accountant, budget, cashier, supply, inspector) with a typed name. Signed documents keep who actually signed (`certifiedBy`, `approvedBy`). Offices have a Head column that is printed nowhere.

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

**Today:** each report has its own selector: month (RSMI, taxes), quarter (alphalist), as-of date (TB, aging), range (ledger, statements) or year (SAAODB). Some reports export CSV. There is no template layer.

**Add:**
- one period picker (day, month, quarter, year, range) for every register-type report;
- report templates: title, optional columns, signature block, header and logo;
- Excel export.

**Must stay fixed:** the columns and certifications COA, DBM or BIR prescribe (ACIC, RAAF, FARs, 2307). Removing one needs the auditor's written agreement, so the template should mark which columns are optional.

### 4. Funds and modes of payment
**Items:** PL-02, PL-11, PL-42, PL-51, PL-56, PL-57, PL-75, PL-99.

**Today:**
- seven GAM clusters, each switched on or off;
- bank accounts and fees per cluster;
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

**Today:** procurement starts at the PR; since 2026-12-09 every submitted PR, and a PO made without one, cites its APP line (PL-27).

**Add:**
- PPMP per office and year, and APP consolidated from the PPMPs;
- a version type lookup (Indicative, Final, Amended, Supplemental) with history;
- a yearly CSE price list;
- a PR must cite an APP line (owner decision 3, 2026-11-30): a typed APP reference until planning exists, a rule with no switch to turn it off (built 2026-12-09); the PR checked against the PPMP balance per item and blocked when it goes over (PL-119, owner decision 2026-12-12).

Stages, documents and modes follow RA 12009 (the New Government Procurement Act) and its IRR, not RA 9184.
This is the largest single gap in the list. Time it to the FY 2028 indicative PPMP (early 2027; the BAC to confirm).

### 7. Workflow stages, routing and attachments
**Items:** PL-05, PL-09, PL-33, PL-35 (later; the forms are in Document circulation now), PL-55, PL-114, PL-117.

**Today:**
- fixed state machines: PR → PO → ORS → IAR → DV Boxes A–E;
- separation-of-duties checks in the server;
- notifications through the bell;
- an audit trail.

**Add, per document type:**
- configurable steps (step name, who acts by permission or office head, an amount threshold, optional or required);
- a routing log with "received" timestamps per office;
- attachments that travel with the document, and a required-attachments checklist per transaction type;
- procurement stages per mode of procurement (RFQ, abstract, resolution, award, PO, NOD, IAR), per RA 12009 and its IRR.

**Must stay fixed:** steps can be added but the legal ones cannot be removed or reordered:
- Box B before a PO is approved;
- Box C, then Box D, by different people;
- the requester never approves.

### 8. Budget per office and organization levels
**Items:** PL-03, PL-08, PL-12, PL-13, PL-19.

**Today:** allotments per fund, PAP and class; offices are a flat list.

**Add:**
- an office hierarchy (division → unit);
- allocations per office under each allotment;
- an optional line-item budget by object code;
- alert thresholds;
- the FRA printed from the allocations.

## Missing forms and reports

| Form or report | Asked in | What ATLAS has today |
|---|---|---|
| Inventory and Inspection Report of Unserviceable Semi-Expendable Property (IIRUSP) | PL-109 | Disposal with an IIRUP number; no printed IIRUP or IIRUSP |
| Registry of Semi-Expendable Property Issued (RegSPI) | PL-110 | ICS issues in each item's history |
| Report of Semi-Expendable Property Issued (RSPI) | PL-111 | Same data, no report |
| Return slip for equipment and semi-expendable items | PL-112 | Return recorded; the form is in Document circulation (owner decision 2026-11-29) |
| RAAF covering checks (monthly) | PL-44, PL-45 | RAAF for O.R. booklets only, with no period |
| FAR No. 1-A, FAR No. 2, FAR No. 2-A | PL-14 | FAR No. 1 (SAAODB), FAR No. 3, RAOD, SCBAA |
| Monthly Report of Disbursements (FAR No. 4) / Report of Disbursement for Fund 101 | PL-54 | Journal lists only |
| Fund/Resource Allocation (FRA) | PL-13, PL-113 | None (no budget per office) |
| Statement of Cash Flows | PL-94 | None |
| Statement of Changes in Net Assets/Equity | PL-92, PL-93 | None |
| Notes to the Financial Statements | PL-94 | None |
| Alphalist of Taxes Withheld (monthly, all taxes including compensation) | PL-105 | Monthly summary by ATC, quarterly alphalist of payees, BIR 2307 |
| Report of Checks Issued (RCI, App. 35) | PL-36, PL-38 | None |
| Report of ADA Issued (App. 13) | PL-39, PL-40 | LDDAP-ADA lists |
| Advice of Checks Issued and Cancelled (ACIC, App. 39) | PL-47–PL-51 | None |
| Cancelled checks report; Request and Notice of Check Cancellation | PL-34, PL-35 | Voids recorded on the DV; the forms are uploaded to Document circulation (owner decision 2026-11-29) |
| Unreleased checks report | PL-52, PL-53 | Built 2026-12-09 (Unreleased checks; CSV, or the browser's print until the Print button is fixed) |
| Authority to Debit/Credit Account (commercial bank funds) | PL-57 | LDDAP-ADA print only |
| Printed books of accounts (App. 1–4), and the ADA Disbursement Journal (App. 52) | PL-83, PL-96 | On-screen journal list |
| Bank reconciliation statement print with bank-side items (App. 80 for MDS accounts, App. 81 for AGDB accounts) | PL-84, PL-85 | The reconciliation on screen, with no CSV and no signature lines; Print on it is being fixed (the browser's print works meanwhile) |
| PPMP and APP (with versions) | PL-04, PL-22, PL-24 | None |
| RFQ, abstract of quotations as a document, BAC resolution / notice of award | PL-05, PL-29 | Optional abstract inside the PO |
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
3. **Numbering (PL-38, PL-40, PL-63, PL-64):** the exact format of each series, and whether each one resets yearly or monthly.
4. **"Immediate head of office" (PL-37, PL-41, PL-46):** the head of which office? (Decided: the head appears as "Noted by" only.)
   - the preparer's office;
   - the Cashier's Office;
   - the requesting office.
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
9. **Procurement planning (PL-04, PL-22–PL-28, PL-119):**
   - the PPMP and APP templates in use;
   - how the versions are approved;
   - where the CSE price list comes from. (Whether a PR over the PPMP is blocked is decided: it is blocked.)
10. **Procurement and inspection (PL-05, PL-30, PL-114):**
    - the stages per mode of procurement;
    - what "supplier name blank" on the PO means;
    - who sits on the Inspection Committee, and who signs which part of the IAR.
11. **Approval routes (PL-09):** for PR, PO and DV, the approvers in order, and any amount above which another approval is needed.
12. **Attachments (PL-117):** the documentary requirements per transaction type that the Chief Accountant checks at Box C.
13. **Taxes (PL-105):** the "Alphalist of Taxes Withheld" sample. Must it include compensation tax from payroll, and is a BIR file format expected?
14. **Daily consolidation and journals (PL-96, PL-120):** has COA agreed to one summary JEV per day? Confirm that SDO and payroll-advance liquidations (App. 41) go to the CDJ and travel liquidations (App. 44) stay in the GJ.
15. **SMO forms (PL-109–PL-112):** the versions of the IIRUSP, RegSPI, RSPI and return slip in use, since some COA Circular 2022-004 annex numbers are unconfirmed (`docs/finance/RESEARCH-RULES.md`).
16. **Student fees and collections (PL-103, PL-118; UIS-PL-26, 28, 38, 51):**
    - Are student fees recorded at assessment (accrual) or on collection? The Chief Accountant and the COA auditor decide.
    - How is the UniFAST billing recorded: Due from NGAs, or income on receipt?
    - Who is designated in writing to issue orders of payment (GAM App. 28)?
    - Are online payments (e.g. Link.BizPortal) receipted by eOR, and credited straight to Cash in Bank?
17. **The APP rule (PL-27):** what the office meant by "a PR can be created without an APP", and the APP reference the BAC
    wants typed on a PR until planning exists (owner decision 3: a PR must cite an APP line, RA 12009).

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
| **Year-end NCA reversion** (Fund 01) is not built. | — | With the year-end closing (PL-82). |
| **Procurement under RA 12009**: no row cited the new law. | PL-05, PL-27; themes 6 and 7 | The procurement wave, in four steps. |

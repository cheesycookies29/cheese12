# Controller, Round 1: the 32 Missing FMIS rows

**Lens:** Philippine government accounting and treasury: COA (GAM for NGAs, COA Circular 2015-007), the COA-DBM
budget execution and accountability reports (JC 2019-1), RA 12009 and its IRR, the MDS cash rules (NCA, check, ACIC,
LDDAP-ADA), PPSAS financial statements, and semi-expendable property (COA Circular 2022-004). Rule references marked
*to confirm* could not be read in the primary text from here (see `docs/finance/RESEARCH-RULES.md`, access notes).

**Checked against:** `server/finance.js`, `finance-budget.js`, `finance-supply.js`, `finance-cash.js`,
`shared/finance.js`, `public/js/finance/views/*` as they stand today. Paths below are relative to `lms/`.

## The short version

1. **31 of the 32 rows are really Missing.** One is Partly: **PL-65** (accounts can already be switched off,
   `PUT /api/finance/accounts/:code`). One is a vendor quirk with a real need behind it: **PL-17** (ATLAS has no
   monthly fields to default).
2. **Four requests would weaken a control if built as asked**, and should be met another way:
   - **PL-47, PL-49** (drop the ACIC No.; drop "Received / Verified / Posted by"): decline. The ACIC is the bank's
     document as much as ours. Meet the real complaint (typing) by filling the ACIC automatically.
   - **PL-48, PL-50** (drop the allocation no. and the object code): only with the COA auditor's *and* the servicing
     bank's written agreement; auto-fill them instead.
   - **PL-27** (a PR without an APP): already decided the other way (owner decision 3). One hole remains: a **PO can
     be made with no PR at all** (`POST /api/finance/pos`, `prId` optional), so the APP rule must sit on the PO too.
   - **PL-65** (delete accounts): delete only accounts the school added and never used anywhere; prescribed
     accounts and any account with history are hidden, never deleted.
3. **Two requests are right but need a guard:** "head of office" as a signatory (PL-37/41/46) must be *added* to the
   accountable officer's own certification, never replace it, and must never resolve to the preparer; supplier name
   blank on the RFQ (PL-29) is correct, but the RFQ must still record *who it was sent to*.
4. **The best first batch adds no new kind of record:** six reports built from data ATLAS already keeps
   (RegSPI, RSPI, IIRUSP, unreleased checks) plus two small rules (APP reference, account clean-up). That fits the
   owner's 2026-11-30 deferral of the safeguards: nothing in it widens the storage problem.

## Status changes I propose

| Row | Now | Proposed | Why |
|---|---|---|---|
| PL-65 | Missing | **Partly** | Switching an account off already hides it (`server/finance.js` `PUT /api/finance/accounts/:code`, `active`). What is missing is deleting an added, never-used account. Default accounts are re-added by `mergeChart` anyway. |
| PL-17 | Missing | **Not ATLAS** (quirk), with the need moved to the budget wave | ATLAS has no monthly fields; "blank = 0" is a vendor validation habit. The need behind it is the Monthly Disbursement Program (DBM BED, *to confirm the current form number*). Record the rule ("blanks are 0; months must add up to the allotment") as a design rule for that build. |
| PL-47 to PL-50 | Missing | **Missing (ACIC); removal not recommended** | The ACIC is not built. The removals are a separate question for the COA auditor and the bank; the row should say ATLAS will build the prescribed form, auto-filled. |
| PL-41, PL-46 | Missing | Missing, effort "(in PL-37)" | Same rule as PL-37 (already so in the matrix). |
| PL-24 | Missing | Missing, effort "(in PL-22)" | The APP uses the PPMP's version engine; counting M twice overstates the wave. |
| PL-92 | Missing | Missing, effort "(in PL-94)" | The title is right (PPSAS 1); it is one of the PL-94 statements. |
| PL-53 | Missing | Missing, effort "(in PL-52)" | A period picker on the same report. |

No row moves to Has. The data for PL-52, PL-109, PL-110 and PL-111 exists, but no report does.

## Row by row

Columns: **Really Missing?** (with the code checked) · **Right under the rules?** · **What it takes** (S ≤ 3 days,
M 1–3 weeks, L > 3 weeks; includes tests and guides) · **Question for CBSUA**.

### A. Budget and procurement planning (the PPMP/APP wave)

| ID | Really Missing? | Right under the rules? | What it takes | Question for CBSUA |
|---|---|---|---|---|
| PL-04 APP/PPMP in realignment | Yes. No PPMP/APP anywhere. Worse: today a realignment can only be done by **editing an appropriation's amount in place** (`PUT /api/finance/appropriations/:id`) or deleting an unused allotment (`DELETE /api/finance/allotments/:id`); there is no modification document. | Right. A realignment changes the legal authority to spend, so it must be a **document** citing its approving authority: DBM approval for GAA modifications that need it, a Board of Regents resolution for IGF (RA 8292). The APP must then be amended to match (RA 12009: no procurement outside the APP). | **M** for the modification record (from/to fund, PAP, class, object code, amount, authority and reference no., date; the original line never edited; RAOD and SAAODB show it). The APP link comes with PL-22/25. | Who approves each kind of realignment at CBSUA (DBM, BOR, President), and is a BOR resolution number always available? |
| PL-12 Budget per office | Yes. Allotments are fund × PAP × class (`budgetLine`); the ORS `office` is optional and not defaulted (`obligationFields`). | Right, as **internal** control. The legal check stays at Box B against the allotment; the office allocation is a second, stricter layer. It must never loosen Box B. | **M**: allocations per office under each allotment (sum ≤ allotment), the ORS office required once allocations are on, Box B checks both balances, reports by office. Needs the office hierarchy (PL-19). | Divisions or units? Is the office allocation a hard stop or a warning at Box B? |
| PL-13 FRA | Yes. | Not a COA or DBM form that I know of; an internal CBSUA allocation document (*to confirm*). Fine to print. | **S** once PL-12 exists (a print from the allocations, to CBSUA's sample). The matrix's M counts PL-12 twice. | A sample FRA, and who signs it. |
| PL-17 Monthly fields = 0 | No monthly fields exist. | Vendor validation habit. The real need is a monthly disbursement program. | Not as a row. If the MDP is built (M), blanks count as 0 and the twelve months must equal the allotment, which is the control that matters. | Does the Budget Office prepare a monthly disbursement program in the system, or only for DBM? |
| PL-22 PPMP versions | Yes. | Right. RA 12009's IRR has an **indicative** PPMP (with the budget proposal) and a **final** PPMP (after the budget is approved), then amendments (*to confirm the IRR section*). "Supplemental" is CBSUA's word for a mid-year addition; map it to an internal "amendment" kind (theme 5) so the rule does not depend on a label. | **L**: PPMP per office and year, lines (item or project, CSE flag, qty, estimated cost, mode, schedule, source of funds), version type and history, one current version, approved by the head of office, frozen once approved; changes only by a new version. A CSV import of the GPPB template should come first so the FY 2028 indicative PPMP can be loaded before the screens are done. | The PPMP template in use, who approves each version, and whether the modernized PhilGEPS now requires the PPMP/APP to be prepared there (*to confirm*; if so, ATLAS imports rather than duplicates). |
| PL-24 APP versions | Yes. | Right (GPPB APP format; indicative and final, then amended as approved by the HOPE). | **(in PL-22)**: the same version engine. | Same as PL-22. |
| PL-25 Simpler APP updating | Yes. | Right and the safer design: the APP is **consolidated** from approved PPMPs by the BAC Secretariat and changed only by amendment. A retyped APP is where PPMP and APP drift apart. | **M**: consolidate, show the differences against the last approved version, approve, post-approval lock; print in the GPPB layout; an APP-CSE extract for the PS-DBM. | Who consolidates (BAC Secretariat?) and who approves (the President as HOPE?). |
| PL-26 CSE prices yearly | Yes. Stock items have no price (`itemFields`). | Right. CSE is bought from the PS-DBM at its price list; a yearly list keeps PPMP and PR estimates honest. | **M**: a price list per year (CSV import of the PS-DBM list: code, item, unit, price), default unit cost on PPMP and PR lines, a CSE flag on items. | Where the list comes from (PS-DBM Virtual Store export?) and who loads it. |
| PL-27 PR without an APP | Yes (owner decision 3). `POST /api/finance/prs` takes no APP reference. **Also:** `POST /api/finance/pos` accepts no PR at all, so the rule can be walked around. | The request as worded is wrong (RA 12009: no procurement outside the APP); the decision stands. | **S now:** a required APP reference (text, e.g. APP year, line or project code) on every PR, and on any PO made without a PR; a setting that once on cannot be switched off; shown on the PR print. In the wave, the text becomes a link to an APP line (PL-28). | The APP reference format the BAC wants typed. Which modes (e.g. emergency negotiated procurement) may cite the APP *after* the fact, and how the APP is then updated (*to confirm in the IRR*). |
| PL-28 PR only once a PPMP exists | Yes. | Right. | **M** with PL-119: PR lines picked from the office's current approved PPMP. | Same as PL-119. |
| PL-119 PR over the PPMP | Yes. | Right, and it is the control behind PL-27/28. | **M** (with PL-28): check each PR line against the PPMP balance (amount, and quantity for goods). Recommend **block on amount**, warn on quantity; over the PPMP needs an amended or supplemental PPMP, not an override button. Like decision 3, once on it cannot be switched off. | Block or warn? (My advice: block on amount.) |
| PL-29 Supplier not required on the RFQ | Yes; there is no RFQ (quotes live inside the PO, `quotes`). | **Right.** An RFQ is a solicitation to many prospective suppliers; it is printed with the supplier blank or one copy per supplier. Not a weakened control, **provided** ATLAS records the distribution list (to whom and when it was sent, and the PhilGEPS posting where required) so the minimum solicitations can be shown (*number to confirm under the RA 12009 IRR for SVP*). The PO stays different: an approved PO must name its supplier (PL-30). | **S** for the RFQ alone (number, PR link, items without prices, deadline, distribution list, blank-supplier print). Quotes and the abstract as documents stay with PL-05 (L). | Do they send one generic RFQ or one per supplier? Is it posted on PhilGEPS for SVP? |

### B. The cashier's registers (checks, ADA, ACIC, disbursements)

All of these are reports from data ATLAS already keeps: paid DVs with check number, date, fund and cash account
(`payDv`), voided checks with reason (`d.voided`), Box E receipts (`d.receipt`), LDDAP-ADAs, NCAs (`finNcas`). None
needs a new kind of record. They share one build: a period picker, a report template with **prescribed** and
**optional** columns, and the signatory rule (themes 2 and 3).

| ID | Really Missing? | Right under the rules? | What it takes | Question for CBSUA |
|---|---|---|---|---|
| PL-36 RCI daily/monthly/yearly | Yes. No Report of Checks Issued (GAM App. 35). | Right. The RCI is the disbursing officer's report to Accounting and the basis for the Check Disbursements Journal; daily is the prescribed rhythm, month and year are summaries. | **M**, including the shared period picker and Excel export: per bank account/MDS sub-account and fund; check no., date, DV and ORS no., payee, UACS, amount; cancelled checks shown as such; total ties to the credits to that cash account in the CkDJ. | Their sample RCI. |
| PL-37 Signatory = immediate head of office | Yes. Six fixed keys (`DEFAULT_FINANCE_SETTINGS.signatories`); the office Head column is printed nowhere. | **Partly right.** The RCI, Report of ADA Issued and RAAF are **certified by the accountable officer** who issued the checks; that certification cannot be delegated or replaced. A head-of-office signature can be **added** as "noted/approved". And if the preparer *is* the head, the rule must not put the same person on both lines. | **S** (theme 2): a slot rule "head of the document's office" from Control panel → offices, resolved at print and frozen once signed; refused or flagged when it resolves to the preparer. | Head of *which* office (Q4 in the matrix), and is it an extra line or a replacement? (If replacement: not recommended.) |
| PL-41 (Report of ADA Issued) | As PL-37. | As PL-37. | (in PL-37) | As PL-37. |
| PL-46 (Checks on hand) | As PL-37. | As PL-37; the RAAF (App. 67) is certified by the accountable officer. | (in PL-37) | As PL-37. |
| PL-47 Remove the ACIC No. | Yes; no ACIC (GAM App. 39). | **No.** The ACIC number is the reference the servicing bank uses to match and honour MDS checks, and the agency's sequence control over what it advised. Removing it breaks the bank's reconciliation and our own gap check. | **M** for the ACIC itself: per MDS sub-account, auto-numbered (theme 1), listing checks issued *and* cancelled from `payDv` and `d.voided`, NCA reference, UACS, amounts; total ties to the RCI. Built **as prescribed**. | Why they want it removed. My guess: the vendor makes them type it; ATLAS numbers it. |
| PL-48 Remove the allocation number | As PL-47. | Probably the NCA reference (*to confirm on CBSUA's sample*). If so, **no**: MDS checks are drawn against the NCA, and the bank checks the NCA balance. Only with the COA auditor's and the bank's written agreement. | (in PL-47): filled from the NCA register (`finNcas`). | What "allocation number" is on their form. |
| PL-49 Remove Received/Verified/Posted by | As PL-47. | **No.** On the ACIC these are, as I read App. 39, the bank's acknowledgment lines (*to confirm on the official form*). They are blank lines ATLAS prints, not work for CBSUA; removing them removes the evidence that the bank received the advice. | (in PL-47): printed blank. | Who signs those lines today. |
| PL-50 Remove the object code column | As PL-47. | Only with written agreement (the column feeds UACS reporting; *to confirm*). ATLAS fills it from the DV's ORS lines, so it costs nothing. | (in PL-47): a column marked prescribed; switchable only if the template records the agreement reference. | Same as PL-48. |
| PL-51 ACIC only for DBP accounts | Yes (no ACIC). **But no new flag is needed:** the ACIC covers checks paid from the MDS cash accounts (10104040/50/60), which ATLAS already uses for funds 01 and 07 (`fx.cashAccount`), and a bank account's ledger code already says whether it is MDS. | Right in substance: the ACIC is for **MDS** checks only, whichever bank is the servicing bank (DBP or LANDBANK). Commercial-bank (IGF) checks do not get an ACIC. | (in PL-47): select by the cash account; add the servicing bank's name and sub-account no. on the fund 01/07 bank record. | Which bank holds each MDS sub-account. |
| PL-52 "Unreleased Checks" report | Yes as a report. The data is there: status `paid` with no Box E receipt (`/dvs/:id/receipt`). The DV list's Paid tab mixes them with released ones. | Right. It is also the support for any year-end entry on unreleased checks and for stale-check cancellation (*to confirm the auditor's treatment and the check validity period*). | **S**: list paid, not received, by fund and bank, with age buckets; total ties to the GL (cash credited, payable still owed to the payee). | Does the auditor require a year-end entry restoring unreleased checks to cash? |
| PL-53 Yearly | As PL-52. | Right. | (in PL-52) | — |
| PL-54 Report of Disbursements, Fund 101 | Yes. Only journal lists. | Right: **FAR No. 4, Monthly Report of Disbursements** (JC 2019-1; GAM App. 23), monthly, to the DBM Regional Office for SUCs. "Fund 101" is CBSUA's code for GAA (our fund cluster 01, theme 4). | **M**: per month and fund, disbursements by NCA and mode (MDS checks, ADA, tax remittance advices, others), against the NCA received; from paid DVs, LDDAPs and tax remittances. Ties to the cash-MDS credits. | Their submitted FAR 4 for one month, to tie against. |

### C. Routing and attachments

| ID | Really Missing? | Right under the rules? | What it takes | Question for CBSUA |
|---|---|---|---|---|
| PL-55 Cashier's receiving time | Yes. Timestamps exist only at Box C and Box D (`certifiedBy.at`, `approvedBy.at`); "submitted" is a flag with no time; payment keeps a date only. | Right; good practice for processing-time monitoring (Citizen's Charter, *to confirm whether it applies to internal steps*). The control: "received" is clicked by the **receiving** office, never stamped by the sender. | **M** (theme 7): a routing log per document (sent by, received by, office, time), a tracking report with time at each office. A cheap first step (**S**): add the time to submit, pay and Box E. | Which offices log receipt: Accounting, Budget, Cashier only, or every office? |
| PL-117 Attachments follow the document | Yes. Finance takes no attachments; Box C asks for one checkbox, `docsComplete` (`/dvs/:id/certify`). | Right. COA Circular 2012-001 prescribes the documentary requirements per transaction type; Box C certifies they are complete. A checklist per type, with the files, makes that certification real. Attachments must be **locked after Box C** (added later only with a note, never removed). | **M**, **after the storage move**: files on PR, PO, IAR, ORS, DV, liquidation (reuse `server/files.js`); a required-documents checklist per transaction type, ticked at Box C; files visible at every step. This adds data volume, so it belongs behind the deferred safeguards. | The Chief Accountant's checklist per transaction type (matrix Q12). |

### D. Chart of accounts

| ID | Really Missing? | Right under the rules? | What it takes | Question for CBSUA |
|---|---|---|---|---|
| PL-65 Delete unused accounts with no balance | **Partly.** Switch-off exists and hides the account from entry. Default accounts cannot be deleted for good: `mergeChart` re-adds them on every update. | **Partly right.** The Revised Chart of Accounts is prescribed by COA (GAM Vol. III); the school does not delete prescribed accounts, it simply does not use them. An account with any history (posted, draft or reversed JEV, ORS/PO line, bank account, revenue item) is never deleted: old entries must still show their title. An account the school **added by mistake and never used** can be deleted; that is housekeeping, not a control issue. | **S**, together with PL-66: delete only custom accounts with no reference anywhere (audit-logged); refuse switch-off while the account has a balance in any fund; an "inactive" filter so hidden accounts stay out of the way. | Which accounts they want gone: if they are COA defaults, the answer is hide. |

### E. Financial statements

| ID | Really Missing? | Right under the rules? | What it takes | Question for CBSUA |
|---|---|---|---|---|
| PL-92 SCNA/E title | Yes; no SCNA/E (FINANCE-PLAN §4). | Right: "Statement of Changes in Net Assets/Equity" is the PPSAS 1 / GAM title. | (in PL-94) | — |
| PL-94 Cash flows and Notes | Yes. Only Position and Performance (`/statements/position`, `/statements/performance`). | Right; the complete set under PPSAS 1 and the GAM includes SCNA/E, the Statement of Cash Flows (**direct method**, PPSAS 2 as applied by the GAM), the SCBAA (built) and the Notes. Due to COA and DBM by 14 February (*GAM, as quoted secondhand*). | **L**: (1) SCNA/E from equity accounts, the period's surplus and prior-period adjustments; needs the two-step close first (PL-82, S). (2) SCF, direct method, classified from the **counterpart** lines of each cash entry, with a mapping per account the accountant can set; payments of payables traced back to the PO line so PPE purchases land in investing, not operating. (3) Notes as an editable template with ATLAS schedules (PPE, receivables, payables, budget-to-actual reconciliation per PPSAS 24). Each statement ties to the TB. | Their last year's full set (matrix Q8): per fund, consolidated, comparative? |

### F. Semi-expendable property (COA Circular 2022-004)

| ID | Really Missing? | Right under the rules? | What it takes | Question for CBSUA |
|---|---|---|---|---|
| PL-109 IIRUSP | Yes. Disposal records mode, date, IIRUP no. and appraised value (`/property/:id/dispose`), nothing prints. **Each item gets its own IIRUP number** (`fx.nextNo('iirup')` per item), so one report cannot list several items today. | Right: the IIRUSP is the circular's disposal form for semi-expendable property (annex no. *to confirm*). Note the process: the custodian lists the unserviceable items, the head approves, the inspection officer and a witness attest the disposal. ATLAS does it in one step by the property officer; the print should carry all three blocks. Semi-expendable items already issued are already expensed, so the disposal posts no entry (as coded). | **S**: a batch disposal (several items, one IIRUSP no.) and the print; the PPE IIRUP print (App. 75) from the same code, since it is also missing. | Their IIRUSP version (matrix Q15). |
| PL-110 RegSPI | Yes. The route comment in `finance-supply.js` promises a "register of semi-expendable property issued", but only the physical count (`/property-count`) exists. | Right (Annex A.4): kept by the supply unit, per type (high- and low-valued), each ICS issue, return, re-issue and disposal with the balance. | **S**: from each item's `history` (ICS no., date, office, custodian, useful life, amount), per fund, year and value class. | — |
| PL-111 RSPI | Yes. | Right. Under the circular the RSPI is what the supply unit gives Accounting **as the basis for the entry**, like the RSMI. ATLAS already posts one JEV per ICS issue. | **S**: a monthly RSPI from the ICS issues, showing each issue's JEV no., and a total that **ties to the month's credits** to the semi-expendable inventory accounts (1040501x/1040601x). That makes it a reconciliation, not just a list. | The Chief Accountant: keep one entry per issue (today), or one monthly entry from the RSPI like the RSMI? Either is defensible; the second is closer to the circular. |

Found while checking: ATLAS treats a ₱5,000.00 item as **high-valued** (`semiHighValue`: "from this cost"); the
research note says low-valued is "≤ ₱5,000" (*to confirm in the circular*). It changes which RegSPI an item falls in.

## What must not move (non-negotiables)

| Control | Basis |
|---|---|
| The ACIC keeps its number, the NCA reference and the bank's acknowledgment lines | GAM App. 39 and the MDS rules; the bank is a party to the form |
| An accountable officer certifies their own reports (RCI, Report of ADA Issued, RAAF); a head-of-office line is added, never substituted, and never the same person as the preparer | Accountability for public funds is personal (GAM; COA rules on accountable officers) |
| No PR or PO without an APP reference; once the rule is on, it stays on | RA 12009; owner decision 3 |
| No account with history is ever deleted; prescribed accounts are hidden, not removed | Revised Chart of Accounts (GAM Vol. III); audit trail |
| Budget documents are never edited in place: realignments and PPMP/APP changes are new versions with an approving authority | DBM budget execution rules; BOR authority for IGF (RA 8292); audit trail |
| Attachments are locked once Box C certifies | COA Circular 2012-001; the certification must mean what it says |

## Do not build

1. **PL-47 and PL-49 as asked.** Build the prescribed ACIC, auto-filled. If CBSUA insists, the answer is the
   COA auditor's and the servicing bank's written agreement, recorded on the template; I would still advise against.
2. **PL-48 and PL-50 as asked**, unless the same written agreement exists. Auto-fill makes them free.
3. **A switch to turn the APP rule or the PPMP limit off** (PL-27, PL-119).
4. **Deleting default (COA) accounts** (PL-65): `mergeChart` would bring them back, and it should.
5. **PL-17 as a stand-alone row.** Fold it into a monthly disbursement program if that is ever built.
6. **Office allocations that bypass Box B** (PL-12): they are a second check, never a substitute.

## Batches, in order

Each batch is one approval. Efforts count tests and guides. The 2026-11-30 deferral of the safeguards stands, so I
put first what adds no new kind of record.

**Batch 0, decisions only (no build).** Apply the status changes above; record the declines (PL-47–50 as asked,
PL-17); send CBSUA the questions below.

**Batch 1, quick wins from existing data (≈ 2 weeks, all S).**
- PL-27: required APP reference on PR and on any PO without a PR; cannot be switched off. *(owner decision 3)*
- PL-65 with PL-66: delete unused custom accounts; no switch-off while a balance remains.
- PL-109, PL-110, PL-111: IIRUSP (with batch disposal), RegSPI, RSPI tied to the GL; plus the PPE IIRUP print.
- PL-52, PL-53: unreleased checks, with age, tied to the GL.
- PL-55 first step: time on submit, pay and Box E.

**Batch 2, the cashier's register pack (≈ 4–5 weeks; after CBSUA's samples and the auditor's letter).**
The shared kit first (period picker, report template with prescribed/optional columns, Excel export, the
head-of-office signatory rule: PL-37, 41, 46), then PL-36 RCI, PL-47–51 ACIC as prescribed, PL-54 FAR No. 4. The same
kit closes the Partly rows PL-38/40 (numbering reset), PL-39 (Report of ADA Issued), PL-44/45 (checks in the RAAF).

**Batch 3, procurement planning (≈ 10–12 weeks, in four steps; time to the FY 2028 indicative PPMP).**
1. Office budgets: PL-19 hierarchy, PL-12 allocations, PL-13 FRA, PL-04 realignment as modification documents (M+S+M).
2. Planning documents: PL-26 CSE price list, PL-22/24 PPMP and APP with versions, PL-25 consolidation (L). Start with
   the **CSV import of the GPPB PPMP template**, so the indicative PPMP can be loaded early in 2027 even before the
   screens are finished.
3. PR within the PPMP: PL-28, PL-119; the PL-27 typed reference becomes a link to an APP line (M).
4. RFQ to award: PL-29 RFQ with distribution list, then PL-05's abstract, resolution and NOD (S, then L).

**Batch 4, routing and attachments (≈ 3–4 weeks; after the storage move).** PL-55 routing log, PL-117 attachments
and the Box C checklist. Both add data volume, so they wait for the safeguards.

**Batch 5, the full set of financial statements (≈ 4–5 weeks).** PL-82 two-step close first (S), then PL-92/94:
SCNA/E, SCF (direct), Notes. Needed by the first year-end close of the pilot fund; it can run in parallel with
Batch 3 if a second builder is available.

## Close-cycle cost (what each batch adds to the month-end)

- Batch 1 adds two monthly ties: RSPI to the semi-expendable credits, unreleased checks to the payables. Both are
  automatic; they *remove* manual work.
- Batch 2 makes the RCI and ACIC daily outputs for the cashier, and FAR 4 a monthly one; each ties to the cash
  ledger, so the bank reconciliation (PL-84) gets easier.
- Batch 3 adds the most work for offices (PPMP per office, amendments). Expect pushback from end users; the
  answer is the import and the price list, not looser rules.
- Batch 5 adds the year-end mapping review (cash-flow classes, Notes) once a year.

## Questions for CBSUA, by office

**Accounting (Chief Accountant) and the COA auditor**
1. Which ACIC fields (ACIC No., allocation no., object code, the bank's lines) do you want removed, and why? Any
   removal needs the auditor's and the bank's written agreement.
2. RSPI: one entry per ICS issue (as ATLAS does) or one monthly entry from the RSPI?
3. Treatment of unreleased checks at year end.
4. Which chart-of-accounts entries do you want deleted? (COA defaults: hidden, not deleted.)
5. Last year's full set of statements (per fund, consolidated, comparative?).
6. The documents checklist per transaction type for Box C.

**Cashier**
7. Samples: RCI, Report of ADA Issued, ACIC, RAAF for checks, unreleased checks, FAR No. 4.
8. "Immediate head of office": which office, and an added line or a replacement?
9. Which bank holds each MDS sub-account (DBP, LANDBANK)?

**Budget Office**
10. Who approves each kind of realignment (DBM, BOR, President)?
11. Divisions or units for allocations; hard stop or warning; a sample FRA.
12. Is a monthly disbursement program prepared in the system?

**BAC and Supply**
13. PPMP and APP templates in use; who approves each version; whether PhilGEPS now hosts them.
14. Source of the CSE price list; who loads it.
15. The APP reference format to type on PRs until planning exists.
16. RFQ: one generic or one per supplier; PhilGEPS posting for SVP.
17. Versions of the IIRUSP, RegSPI and RSPI in use (annex numbers).

## Dependencies on other members

- **Guardian:** confirm the RA 12009 IRR sections for PPMP/APP versions, the SVP solicitation minimum, and whether
  PhilGEPS now hosts the PPMP/APP; confirm the ACIC layout (App. 39) lines.
- **Architect:** the report template layer (prescribed vs optional columns) and the version engine for PPMP/APP are
  shared kits; the attachments build depends on the storage move.
- **Advocate:** the guides for each batch (accountant, cashier, budget, supply, and a new BAC section in Batch 3).
- **Skeptic:** test that the APP rule, the PPMP limit and the head-of-office rule cannot be bypassed (PO without a
  PR; preparer who is the head; voided and re-issued checks on the ACIC).

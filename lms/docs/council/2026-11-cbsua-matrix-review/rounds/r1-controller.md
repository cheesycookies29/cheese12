# Round 1: Controller (FMIS rows, and the UIS fees ↔ collections ↔ JEV chain)

**Core position.** I checked all 120 FMIS rows against the code. 119 statuses hold; PL-27 is wrong.
The other corrections are about wording and effort, including UIS-PL-11's stale "To meet it". The
real finding is in the fee chain that went live on 2026-11-29. It is
**COA-correct on cash basis**: O.R. from a booklet, then RCD, then the CRJ entry, then the deposit. But
it has six control gaps that a COA auditor would write up in a Fund 05 pilot's first year. Fix
them before procurement planning, because every student's money now passes through this chain.
Paths are relative to `lms/`.

## 1. Order of payment → O.R. → RCD → CRJ, checked against GAM

| Step | ATLAS | GAM / COA | Verdict |
|---|---|---|---|
| Order of payment | The registrar issues it from the assessment (`server/fees.js:749-776`) | App. 28 is "issued by Accounting from the bill" (`docs/finance/RESEARCH-RULES.md:233, 350`) | Acceptable only with the Chief Accountant's **written designation** of the registrar. No question asks for it |
| O.R. | AF 51 from the collector's booklet per fund (`finance-cash.js:510-539`) | Accountable form, issued in sequence | Correct. But the date is checked only against the future (`:513`), so a later serial can carry an earlier date |
| Online mode | `online` goes through Cash–Collecting Officers, then needs a deposit slip (`:528, :599`) | e-collections land in the bank (COA Circ. 2013-007, 2021-014) | **Wrong entry.** Online should be Dr Cash in Bank directly, with no deposit step. The demo does this with UniFAST's transfer (`finance-demo.js:214, 227`) |
| O.R. cancel | Only the collector, before the RCD, **or any administrator** (`finance-cash.js:545`) | Only the issuer; all copies kept | Remove the admin bypass (first council's gate) |
| RCD → CRJ | The collector's **Prepare and post** posts the CRJ JEV (`:581-586`) | The RCD is the basis of the CRJ "via JEV" prepared by Accounting | System JEVs are fine, but Accounting never reviews them. `accountant.md:15` ("the only office that posts journal entries") is untrue for RCDs and paid DVs |
| Deposit | Dr Cash in Bank / Cr Cash–Collecting Officers, with the slip no. (`:593-606`) | Deposited intact daily or by the next banking day | Correct; `depositDays` flags late deposits |

The administrator's `'*'` (`shared/roles.js:27`, honoured by `userCan` at `:217`) still carries
`finance.collect`, `finance.accounts` and `finance.approve`. So the first council's condition
"administrators lose transactional powers" is **still open**.

## 2. Receivables (PL-103) and free higher education

**PL-103 is Partly, rightly.** Assessments post nothing. In the demo, UniFAST's payment is an O.R.
crediting School Fees (40202010) on receipt. That is cash basis.

GAM Vol. I prescribes the accrual basis (PPSAS). On exchange revenue (PPSAS 9), tuition is earned
over the term. The accrual-correct entry at assessment, per fund and campus, as one term summary JEV
(GJ), would be:

| Account | Dr | Cr |
|---|---|---|
| 10301010 Accounts Receivable (students, net payable) | 2,500,000 | |
| 10303010 Due from NGAs (CHED–UniFAST, FHE share) | 7,000,000 | |
| 10303030 Due from LGUs (LGU grants deducted) | 500,000 | |
| 40202010 School Fees (gross assessed) | | 10,000,000 |

Then the RCD credits 10301010 and not revenue. UniFAST's bank credit clears 10303010. A shortfall is
traced per student: rebill the student (Dr 10301010 / Cr 10303010) or reverse it (Dr 40202010 /
Cr 10303010). A re-assessment posts only the difference.

**The other side, in fairness:** many SUCs book on collection, and the Higher Education Support Fund
treatment (CHED-DBM JMC 2017-1) varies by GAA year. Some auditors treat the UniFAST transfer as a fund
transfer rather than as School Fees. So this is a **Chief Accountant and COA auditor decision**, not
mine. What is non-negotiable either way:
- a numbered, **frozen** UniFAST billing. Today the "FHE billing CSV" is recomputed from current
  assessments, so a later re-assessment silently changes what was billed;
- a per-student match of UniFAST's payment to that billing.

**Subsidiary ledger.** `tracksCard` (`shared/finance.js:292`) would demand a card for each of
thousands of students. Keep the student sub-ledger in Academic (assessments and orders). Tie GL
10301010 to it at close +5 through a generated Schedule of Accounts Receivable (App. 55) with aging.

## 3. Document payments (the brief's "PL-36")

UIS-PL-36 in the matrix is the **data-export** row. The document-payment path built in a9cbfd3 sits on
no row. That path is sound: an order of payment, then the cashier's O.R., then the request is paid.
Two holes remain:
- **"Paid outside ATLAS"** (`server/academic.js:926-935`) records a typed O.R. number that is never
  checked against `finReceipts`, so a collection can bypass the CRJ.
- **A paid request can be cancelled with no refund path.** Nor can an over-payment after a
  re-assessment be refunded. Nothing in `fees.js` handles refunds; a refund needs a DV linked to the
  O.R.

## 4. What Finance should build next

Procurement planning is the largest missing cluster: PL-04, 05, 12, 13, 22, 24–30, 102, 113–115 and
119, about 16 rows and **two L builds**. But it is not first. The order:
1. **The gates**, unchanged.
2. **The collections hardening above**, about 3 weeks. It is live and touches every student.
3. **The cashier's register pack**, M. Check booklets as accountable forms, the RCI, a RAAF that
   covers checks, and the unreleased and cancelled checks reports. One build closes PL-31, 34, 36, 38,
   44, 45, 52 and 53.
4. **Procurement**, sequenced:
   - office hierarchy and allocations (PL-12, 19, 8, 13);
   - PPMP/APP with versions, APP-CSE and the PS-DBM price list (PL-04, 22, 24–26);
   - the PR drawn from the PPMP with an amount block (PL-27, 28, 119);
   - RFQ → abstract → BAC resolution/NOA → PO/JO → NOD (PL-05, 29, 30, 102, 113–115).

   Time it to the FY 2028 indicative PPMP (early 2027; the BAC to confirm), not mid-year.

## Corrections

| Row | Current | Proposed | Why |
|---|---|---|---|
| FMIS PL-27 | Has; "keep as a setting off/warn/block"; S | **Missing**; "PR must cite an APP line (RA 12009: no procurement outside the APP). Until planning exists, a required typed APP reference. Once on, it cannot be switched off"; S, then in the PPMP wave | Read with PL-28 and PL-119, the office flags this as a control gap. The first council's Controller round (§4) said the block cannot be turned off |
| FMIS PL-103 | Partly; M | Partly; Where add "online collections debit Cash–Collecting Officers; no refunds; FHE billing not frozen". To meet: the term summary JEV (§2), Schedule of AR App. 55 tie-out, a frozen UniFAST billing, sponsor receivables, refunds by DV; **M + S** | §2–3 |
| FMIS PL-118 | Has; — | Has; to meet: "Demo it after: online → Cash in Bank, Accounting review of RCD JEVs, no admin O.R. cancel, O.R. date sequence"; **S** | §1 |
| FMIS PL-82 | Has; "if the auditor wants it"; S | Has; "GAM closes through Revenue and Expense Summary (30301010), then to Accumulated Surplus; build it"; S | `server/finance.js:422` closes straight to surplus |
| FMIS PL-96 | Partly; "confirm with COA" (Q14) | Partly; "SDO and payroll-advance liquidations (RCDisb, App. 41) post to the CDJ; travel liquidations (LR, App. 44) stay in the GJ" | That is how GAM defines the CDJ; narrow Q14 to a confirmation |
| FMIS PL-101, PL-98 | Partly; S | Partly; add "ATLAS prepares the object-code NORSA/NBURSA (App. 12/15) for the Budget Officer"; **M** | Otherwise the RAOD/RBUD by object code disagree with the ledger (first council §2) |
| FMIS PL-84 | "printed BRS (App. 81)" | "App. 80 (MDS) and App. 81 (AGDB)" | `APPENDIX.brs` has 81 only (F6) |
| FMIS PL-01, PL-69 | Has; S | Has; "— (go-live: S)" | Effort convention: a dash for Has |
| FMIS PL-17 | Missing; S | Missing; "S after a monthly disbursement program (BED 3, M)" | S hides the M it depends on |
| FMIS PL-29, PL-30, PL-102 | Workbook: "Configuration / build" | `NEW_MODULE`: Procurement pipeline wave | RFQ and NOD belong to that wave (`cbsua-requests-workbook.py:78`) |
| FMIS Questions | No question on PL-103 or PL-118 | Add Q16 (see Gaps) | The "Confirm with COA" has no question |
| UIS-PL-11 | "Remove the administrator's exception (`server/fees.js:290`)" | "Done 2026-11-29 (`server/fees.js:296-297`)" | Fixed in a9cbfd3; the conflicts row (`academic-lms.md:174`) is stale too |
| UIS-PL-26 | Has; "confirm the template" | Has; add "a numbered, frozen billing per term and campus, matched to UniFAST's payment (FMIS PL-103)"; S | The CSV changes after a re-assessment |
| UIS-PL-28 | Has | Has; add "grants that reduce fees are billed to the sponsor (FMIS PL-103)" | LGU and private grants are receivables nobody collects |
| UIS-PL-38, 51 | Has | Has; add "the Chief Accountant designates the registrar to issue the order of payment (GAM App. 28)" | §1 |
| Workbook T-26 | items `['PL-49']` | `PL-47`–`PL-51` | The note already says PL-47 to PL-50 |
| Workbook T-37 | FORM_PRINTS for PTR/ITR | PAR/ICS print; PTR/ITR do not | `views/print.js` has no PTR; the matrix's own "Found while checking" says so |
| `cashier.md:207` | Fees not on an order of payment are issued as before | Document requests come with an order of payment; walk-in fees use Issue O.R. | Contradicts `:123` |

## Gaps (not on the matrix)

1. **Online collections** are booked through Cash–Collecting Officers and need a deposit slip.
   There is no eOR per COA Circ. 2013-007.
2. **No refunds or credits** for student fees: re-assessment over-payment, or a cancelled paid
   document request.
3. **Sponsor receivables:** grants deducted on the assessment are never billed to the LGU or
   sponsor.
4. **System JEVs without Accounting review:** RCD, deposit and paid DV are posted by the cashier.
5. **O.R. dates are not checked against the booklet's serial order.**
6. **"Paid outside ATLAS" O.R.s are not verified** against Finance's receipts.
7. **Year-end NCA reversion** (Fund 01) is not built.
8. **New Q16 for CBSUA:**
   - Are student fees recorded at assessment or on collection?
   - How is the UniFAST billing recorded (Due from NGAs, or income on receipt)?
   - Who is designated to issue orders of payment?
   - Are online payments (e.g. Link.BizPortal) receipted by eOR?

## Top 5 actions

1. **Close the gates.** Strip `finance.*` transactional permissions from the administrator
   (`shared/roles.js:27`, `finance-cash.js:545`). Then the storage move.
2. **Harden collections** (S each):
   - online → Cash in Bank;
   - RCD and deposit JEVs in an Accounting review queue, signed off by close +5;
   - the O.R. date sequence;
   - outside O.R.s verified;
   - refunds by DV.
3. **Ask Q16** and get the auditor's written position. Then build PL-103: the term summary JEV,
   Schedule of AR (App. 55), the frozen UniFAST billing with the Due from NGAs match, and sponsor
   receivables.
4. **Apply the corrections table.** PL-27 Missing, the UIS-PL-11 text, PL-82/96/101, the effort
   dashes, T-26/T-37, the cashier guide.
5. **Build the cashier's register pack,** then procurement in the four steps of §4, targeted at the
   FY 2028 indicative PPMP.

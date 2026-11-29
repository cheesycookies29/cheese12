# Round 1: Architect: cross-tab consistency, the forms chain and the data model

**Slice:** dependencies, duplicates and contradictions between HRIS, FMIS, UIS and LMS, and the forms chain
(`FORM_TEMPLATES` ↔ `shared/form-catalog.js` ↔ matrix items ↔ `formLink` screens). This was a read-only review. Paths are relative to `lms/`.

## Architect Position: the matrix is one system described in four files

**Core recommendation:** Treat four shared mechanisms as single builds with one row ID each: numbering, offices and identity, approval routes, and reports. Mark the other rows "(in X)". Also correct the six places where one tab says a shared thing is done and another tab says it is not.

**Key argument.** Most cross-tab rows depend on four entities that ATLAS keeps more than once:
- **Office:** Finance `offices {code,name,head}` with head as free text (`server/finance.js:38`), the employee `department` as free text (`server/hris.js:59`), Academic `holdOffices` as strings (`shared/academic.js:105`), and the office strings in the forms catalog.
- **Person:** the account, the employee, the applicant, the student profile and the Finance card.
- **Number series:** two engines (F5).
- **Approval:** one fixed chain per module.

The matrix estimates each request separately, so one engine shows up as M + M + L + M across tabs. It also lets statuses drift: the same need is Configurable in one tab and Missing in another.

## 1. Cross-tab dependencies checked

| Link | Finding |
|---|---|
| UIS fees ↔ FMIS PL-103/118 | Consistent. Receipts flow through `/api/finance/orders-of-payment/:id/receipt` (`server/fees.js:863`), and cancelling a receipt reverses "officially enrolled" (`fees.js:908`). The gap is named only on the Finance side: assessments and the FHE share billed to UniFAST post nothing (PL-103). UIS-PL-26 (Has) should point to it. |
| Fees ↔ storage | The receipt route mutates `finReceipts`, then `ordersOfPayment`, `documentRequests` and `registrations` (`fees.js:893–902`). The rollback `finSnap` restores only collections named `fin*` (`server/api.js:1251`). If a later step throws, the O.R. is rolled back but the order keeps its payment. This is the transaction gap the storage move exists to close. |
| People ↔ Learn accounts | Confirming an appointment makes a **Staff** account by default (`server/appointment.js:525`), and HR cannot give Teacher. A campus move updates only People-side accounts (`hris.js:522`, `appointment.js:567`). LMS-PL-01 and LMS-PL-07 do not mention either, and HRIS PL-057 says "Learn accounts link to employees" without that caveat. HRIS PL-047 (faculty deductions by teaching load) depends on the teacher account ↔ section link, which this breaks. |
| Plantilla ↔ payroll ↔ budget | A payroll ORS uses one fund per run (`server/hris-finance.js:172`) and one allotment per expense class (`:174`). It cannot split by PAP or by the plantilla item's fund. HRIS PL-045 says so; FMIS PL-15 claims "Has… payroll ORS". The payee is one aggregate card per campus (`:133`), so the per-employee compensation-tax alphalist (FMIS PL-105) must come from People. HRIS PL-009 asks for the same BIR alphalist: this is a duplicate. |
| Holds ↔ clearance | The holds of UIS-PL-52 are student-only and manual. HRIS PL-060 (employee clearance) and form T-16 (school-wide clearance) describe the same "accountability per office" concept, and Finance already knows unsettled advances and property. The workbook still lists UIS PL-52 under `DECLINED` (`scripts/cbsua-requests-workbook.py:41`), so `plan()` labels a Has row "Declined / redesigned". |
| X-PL-01 imports | Theme 4 (academic-lms) lists only Academic and Learn consumers. FMIS PL-01 (opening trial balance CSV), PL-26 (CSE prices), PL-85 (statements) and HRIS PL-032 (training CSV) are separate estimates for adapters of the same framework. UIS-PL-35 (M) is also inside X-PL-01's list (L). |
| Duplicate checks | FMIS PL-60 (Not ATLAS, S) and HRIS PL-005 (M) propose the same name-plus-birth-date check. PL-005 also shows that ATLAS itself creates duplicates (a former employee who re-applies). |

## 2. The forms chain, end to end

- **Tags and kinds:** all 59 match between the workbook and the catalog. `test/form-catalog.test.js:62–65` enforces this, but nothing checks module, title or items.
- **Modules:** they agree, apart from tab labels. T-16 sits under tab `HRIS` but its module is school-wide (`home`). T-53 sits under tab `General` but its module is People (`hris`), with a tag in the Learn/school-wide range T-50–T-59.
- **Titles:** eight are retitled to neutral wording (T-06, 10, 11, 13, 15, 19, 70, 64). This is by design: the screens name forms by tag.
- **Items:**
  - T-26 (ACIC) lists only FMIS PL-49, though its note covers PL-47–50 and PL-51 is ACIC too.
  - T-32 (procurement, PPMP in the title) omits PL-04, 22, 28 and 119 (PPMP), PL-102 (NOD) and PL-113.
  - T-16 omits UIS-PL-52.
- **Rows pointing at forms:** every Configurable form-only row has its form (HRIS PL-001→T-13, 026→T-06, 031→T-01, 035→T-09, 036→T-10, 044→T-12; FMIS PL-34/35→T-22, PL-112→T-33). Two rows over-reach:
  - **PL-001** also asks for the budget forms. Those are T-30, a *reference* layout that ATLAS prints on A4, and uploading a file does not change that print.
  - **PL-026** is about the headers of ATLAS's own prints. The same need is UIS-PL-50 (Missing), UIS-PL-15 (Not ATLAS, S) and FMIS PL-95 (Partly).
- **`formLink` ↔ `usedAt`:** `usedAt` is shown to managers (`server/forms.js:141`) but is not tested against the screens.
  - T-08 (`/hris/#/recruitment`) and T-61 (`/academic/#/students`) claim screens that have no link.
  - T-34/T-35 on My accountabilities (`public/js/finance/views/self.js:35`) and T-49 on the student's evaluation page (`public/js/academic/views/self.js:27`) are linked but not listed.
  - For reference layouts, `usedAt` means "where ATLAS prints it", not "asks for it". The catalog comment should say so.

## 3. Builds that would close the most rows across tabs

"Closed" means the row becomes Has or Configurable. "Advanced" means it is still waiting on something else.

| Build | Closes | Advances | Effort |
|---|---|---|---|
| **Reports kit:** period and column picker, all-campus scope, .xlsx writer, global print rules | UIS-PL-08, 30, 36, 40, 46, 57, 58; LMS-PL-12; HRIS PL-002 (9) | HRIS PL-048/049; FMIS PL-36/39/45/53; UIS-PL-25 | M |
| **One numbering engine:** reset period, `{F}{J}{CAMPUS}`, BURS key (F5) | FMIS PL-18, 20, 38, 40, 63, 64; UIS-PL-59 (7) | FMIS PL-10; HRIS PL-062 | M; counters need the new store |
| **Approval routes:** steps, delegates, reminders and escalation | HRIS PL-041, 042; FMIS PL-09; UIS-PL-05, 10, 54 (6) | HRIS PL-040/059; FMIS PL-55/114; UIS-PL-07/09 | L once, instead of about 2L summed |
| **Offices and identity:** one office table with hierarchy and head = employee, `employee.officeId`, person matching | FMIS PL-19, 37, 41, 46 (4) | HRIS PL-005, 042, 045, 048, 053; FMIS PL-12, 60 | M; the enabler for the rest |
| **Lookup lists with fixed meanings** | UIS-PL-14, 23; FMIS PL-33, 74 (4) | HRIS PL-005, 038; FMIS PL-107; UIS-PL-02 | M |

The first council's ranking still holds: **offices and identity** comes first, because approval routes ("head of office"), signatories, alerts and budget-by-office all resolve through it.

## Corrections

| Row | Current | Proposed | Why |
|---|---|---|---|
| FMIS PL-15 | Has | **Partly**; Where: "payroll ORS: one fund per run, one allotment per class (`hris-finance.js:172–174`); split by item/PAP is HRIS PL-045" | The request names payroll across several PAPs |
| HRIS PL-001 | Configurable | **Partly** | Budget forms are ATLAS prints (T-30, reference, A4) |
| HRIS PL-026 | Configurable | **Partly**, effort "(in UIS-PL-50)" | Same need as UIS-PL-50 (Missing) |
| UIS-PL-11 To meet | "Remove the administrator's exception (`fees.js:290`)" | Delete the sentence | Already fixed: `fees.js:290–291` refuses self-approval for everyone |
| academic-lms Counts, UIS | Has 12, Missing 8 | **Has 13, Missing 7** | The rows add up to 13/7 after UIS-PL-52; brief totals 61/54 agree |
| academic-lms theme 10 | "Today: None" | Built 2026-11-29; still to do: employee clearance (HRIS PL-060) and derived holds | Stale |
| academic-lms themes 4 and 9 | Academic rows only | Add FMIS PL-01, 26, 85 and HRIS PL-032 (imports); FMIS PL-18/20/38/40/63/64 and HRIS PL-062 (numbering) | Cross-tab consumers |
| LMS-PL-01, LMS-PL-07, HRIS PL-057 | Silent | Add: "Appoint makes a Staff account (`appointment.js:525`); a campus move skips teacher accounts (`hris.js:522`)" | Open workflow issues are not on these rows |
| HRIS PL-047 | — | Add a dependency on Academic sections, the teacher-account link and LMS-PL-01 | Teaching load lives in Academic |
| HRIS PL-009 / FMIS PL-105 | M + M | Make one row the build; mark the other "(in …)" | Same BIR alphalist |
| FMIS PL-60 | Not ATLAS, S | Keep the status; Where: "ATLAS also creates duplicates (HRIS PL-005)"; effort "(in HRIS PL-005)" | Duplicate build |
| UIS-PL-23, 34, 43, 45, 46, 57, 44, 20, 12; FMIS PL-40, 41, 46, 78 | own effort | "(in UIS-PL-14 / 32 / 36 / 40 / 33 / 17; LMS-PL-08; FMIS PL-38 / 37 / 71)" | Effort is counted twice; HRIS already uses "(in PL-017)" |
| UIS-PL-26 | — | Point to FMIS PL-103 (FHE receivable from CHED not booked) | One-sided link |
| fmis.md:43 | "Nothing … built before the storage move" | "Condition unmet: fees, orders of payment and holds were built on `db.json`" | Contradicted by PL-103/118 |
| Workbook `DECLINED` | includes UIS PL-52 | Remove it, or reword: "Built; hiding grades is an off-by-default setting pending the DPO" | `plan()` marks a Has row Declined |
| Workbook `NEW_MODULE` | procurement wave: PL-05, 113–115 | Add FMIS PL-29 (RFQ) and PL-102 (NOD) | Their parent rows are in the wave |
| `FORM_TEMPLATES` T-26 / T-32 / T-16 | items as listed | T-26: PL-47–51; T-32: add PL-04, 22, 28, 102, 113, 119; T-16: tab General, add UIS PL-52 | Items it answers |
| Catalog `usedAt` T-08, T-61, T-34/35, T-49 | as listed | Add the missing links, or fix `usedAt`; add a test that compares `usedAt` with the `formLink` calls | Managers are shown wrong screens |

## Gaps (not on the matrix)

1. **Storage:** still a whole-file JSON (`server/db.js:1, 274–277`, 66 collections). The rollback is by name prefix (`api.js:1251`) and does not cover the November cross-module writes. "No new feature writes to `db.json`" was not met. This is the first council's condition, and it is open.
2. **No office master:** there are four office lists, and the office head is free text with no account. This blocks head-of-office alerts (PL-053), approvers, signatories and budget by office.
3. **No person identity:** the account, employee, applicant, student and Finance card are separate. Payroll pays one aggregate card, so there is no per-employee payee data in Finance.
4. **Account type is not derived from the employee's category:** faculty become Staff, and Learn access does not follow the campus.
5. **No receivables:** neither student assessments nor the FHE billing are booked. Holds are never derived from balances, advances or property.
6. **Forms chain:** checked only on tag and kind. Items, modules and `usedAt` are not tested.

## Top 5 actions

1. **Close the storage gate before anything else is built.** Build `node:sqlite` with transactional commits across modules. Number counters go into the first schema. Move fees, holds and recruitment off `db.json`.
2. **Build offices and identity as one build:** one office table with hierarchy and an employee as head, `employee.officeId`, person matching, and the account type (Teacher) from Appoint with campus sync. It feeds most of the other cross-tab rows.
3. **Build one numbering engine (F5):** it closes 7 rows across FMIS and UIS.
4. **Apply the Corrections table in one matrix commit:** the 3 status changes, the counts and themes, the "(in …)" efforts, and the workbook's `DECLINED`, `NEW_MODULE` and form items.
5. **Extend `test/form-catalog.test.js`:** compare `usedAt` with the `formLink` calls, and check the workbook's modules and items against the catalog and the matrix IDs.

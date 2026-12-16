# Council: code quality after the Missing rows were built

**Date:** 2026-12-16. **Mode:** review, then fixes.

**Asked by the owner:** after the 35 Missing rows of the compliance matrix were built and checked, "ask council for
their quality analysis for the code and then do updates."

**Panel (6):**
- Architect: how the new modules fit the old ones, the seams between Finance modules, the data model.
- Craftsman: tests, patterns, duplication, dead code.
- Skeptic: edge cases and failure modes, and tried to break each rule.
- Controller: government accounting, treasury and procurement rules in the code.
- Guardian: privacy, separation of duties, audit trails.
- Tuner: speed and memory with a school year of records (about 10,000 students).

A security test of the same code ran alongside. Its findings are kept out of this repository until fixed; those fixed
are listed below without detail.

## Verdict

The new features follow the rules they were asked to follow, and the tests cover the main paths. The members found
three kinds of problem:

1. **Rules that held on the main path but not at the edges**: a correction to a posted grade, a payment dated inside
   a certified report, a payroll voucher asked for twice, an expired NCA, a realignment without the approval its fund
   needs, a person approving what they helped prepare.
2. **Controls that failed open**: a Finance module that was missing at start-up, or a change that waited partway, could
   leave a rule unchecked or undo other people's work. Both now stop the server at start-up instead.
3. **Speed**: with a year of records, some Finance lists, the notes to the statements and the administrator's home
   took 8–20 seconds, and saving the store failed above about 2,500 students.

## What was fixed

All in the commits merged on 16 December; the user-facing changes are in *What's new* under "Fixes from the code
review (16 December)".

| Area | Fixed |
|---|---|
| Finance controls | A Finance change is all-or-nothing without erasing other people's work; Finance modules are checked at start-up; certified cash-report periods are closed; a used bank account keeps its ledger account, fund and type; a cash voucher is checked against the named officer's own advance; dates are Philippine dates; a payroll voucher is never made twice; plan visibility; separation of duties on PPMP, APP and the abstract; Received only at the office a document was sent to; quotation time received |
| Finance accounting | FAR No. 4 counts each payment once; Box C asks for the reason when a required attachment is missing and the voucher says what is lacking; the cash flow statement's TRA and checks; untagged Accumulated Surplus entries; the property note; disposal accounts; delivery charging |
| Budget and procurement | Realignment approvals by type and fund; plan vs budget by fund; the plan's mode of procurement and no splitting; PhilGEPS posting threshold; exact plan quantities; first allocations; NCA validity; history kept on the document |
| People | Holidays; one whole pay period per run; separation and archive instead of deletion; nobody changes their own sign-in account; parents across campuses; audited backup and restore |
| Learn and Academic | The posted record decides "passed"; grading policy re-applied only before final grades; all-or-nothing imports and final grades; the page-leave log; class content within a campus; the evaluation export; old-records batches; two-person corrections of a finalized school year; sealed audit entries |
| Speed | Stores of any size saved and read; backups streamed from disk; sign-ins and read marks saved in batches; indexes while a page is read; capped Finance lists with a count; the home page's figures counted directly (8–20 s down to under 1 s) |
| Security test | The findings rated medium and low were fixed, with tests (one of them in part); none was critical or high |

## Left for later

- A shared test fixture for Finance (each test file builds its own office), and a little dead code. (Static tests of
  the browser code, the peso duplicate and the tests' temporary folders were done in the UI/UX round.)
- The academic dashboard still takes about 1.3 s with 10,000 students (one row per student), and a save still holds
  the server for about 2–4 s at that size; the PostgreSQL design (`../2026-12-postgres/`) is the long-term answer.
- The security test's informational notes, and the rest of its one partly fixed finding.

## Owner's decision (2026-12-16)

The safer defaults the fixers chose are kept: at Box C the accountant gives the reason when a required attachment is
missing; at a requesting office the finance offices record Received unless the routing settings name another group;
the CSE price list stays open to employees, who need it to prepare their PPMP.

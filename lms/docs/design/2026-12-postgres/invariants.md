# The register of invariants (started; completed in Phase 1)

**Parked with the design on 2026-12-09.**

Every rule ATLAS keeps about uniqueness or limits, how it is enforced today, and how it will be enforced in PostgreSQL.
Phase 1 completes this list from every `fail(...)` that guards a duplicate or a limit. **Every row must have a test**
(the invariant suite, DESIGN.md §8.1).

| Rule | Today | In PostgreSQL | Test |
|---|---|---|---|
| A username is unique | checked in `server/admin.js` (`validateUserFields`) | `UNIQUE (lower(doc->>'username'))` on `users` | to write |
| Student numbers are unique | `nextNumber('studentNo')`, `server/numbering.js:39-50` | `t.nextNumber` + `UNIQUE` | to write |
| Employee numbers are unique | `nextNumber('employeeNo')`; duplicates refused in `server/hris.js` | `t.nextNumber` + `UNIQUE` | to write |
| Order-of-payment numbers (OP) are unique and gap-free | `nextNumber('orderOfPayment')`, `server/fees.js` | `t.nextNumber` + `UNIQUE` on `ordersOfPayment` | to write |
| MERF numbers are unique | `nextNumber('merf')`, `server/hris-leave.js` | `t.nextNumber` + `UNIQUE` on `requests` (kind merf) | to write |
| L&D application numbers are unique | `nextNumber('ldApplication')`, `server/hris-ld.js` | `t.nextNumber` + `UNIQUE` on `ldApplications` | to write |
| Document request and appointment numbers are unique | `nextNumber(...)` | `t.nextNumber` + `UNIQUE` | to write |
| DV, JEV, ORS and other Finance numbers are unique per series, fund and period | `nextNo`, `server/finance.js:106-112` | `t.nextNumber` + `UNIQUE` per series | to write |
| O.R. numbers follow their booklet, with no reuse | booklets in `server/finance-cash.js` | `UNIQUE` per booklet + checked in the lock | to write |
| A section never goes over capacity | `seatsTaken(...) >= capacity`, `server/enrollment.js:125,170` | checked in the write lock + deferred constraint trigger | to write |
| A training never goes over its slots | `slotsTaken`, `server/hris-ld.js` | checked in the write lock | to write |
| One IDP per employee per year | `server/hris-ld.js` (restore: `pairs`) | `UNIQUE (employeeId, year)` on `ldIdps` | to write |
| One application per employee per training (while active) | `server/hris-ld.js` `cleanApplication` | partial `UNIQUE` on active statuses | to write |
| One IPCR rating per employee per period, no overlapping periods | `server/hris-perf.js` | `UNIQUE (employeeId, period)` + overlap checked in the lock | to write |
| One open clearance per employee | `openClearanceOf`, `server/hris-clearance.js` | partial `UNIQUE (employeeId) WHERE status = 'open'` | to write |
| One registration per student per term | `server/fees.js` / `server/enrollment.js` | `UNIQUE (studentId, termId)` on `registrations` | to write |
| Nobody approves or decides their own record (leave, L&D, ratings, clearance, grades) | `notOwn`/`notOwnRecord` in each module | unchanged (app rule), tested per route | existing tests |

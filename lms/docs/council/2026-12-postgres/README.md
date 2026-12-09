# Council meeting: can all of ATLAS's data move into PostgreSQL?

**Date:** 2026-12-03. **Mode:** meeting (assessment and recommendation). **Nothing is built until the owner approves.**

**Outcome:** the owner chose PostgreSQL over the council's `node:sqlite` first and had a design written
([../../design/2026-12-postgres/DESIGN.md](../../design/2026-12-postgres/DESIGN.md)); on 2026-12-09 the owner **parked** it.

**Asked by the owner:** "Ask the council to check the current app build we have and if it is feasible to integrate all
the data into PostgreSQL."

**Panel (7):**
- Architect: systems and data model
- Tuner: performance
- Operator: hosting, deploys, backups
- Skeptic: risk
- Guardian: privacy and compliance
- Strategist: scope and order
- Craftsman: tests and code quality

**The record:**
- the brief: [rounds/brief.md](rounds/brief.md);
- opening positions: [rounds/r1/](rounds/r1/);
- cross-examination: [rounds/r2/](rounds/r2/);
- final syntheses: [rounds/r3/](rounds/r3/).

The Tuner's measurements were run on scratch copies; nothing in the repository was changed.

## The answer

**Yes, it is feasible, and all seven members advise against doing it first.** Their unanimous recommendation is:

1. **Now:** move the data off `db.json` onto Node's built-in SQLite (`node:sqlite`), behind a narrow repository layer
   whose tables are designed to move to PostgreSQL later. This is about **6–8 developer-weeks**.
2. **Later, only for a named need:** move to PostgreSQL on **Amazon RDS**, for about **6–9 more weeks**. About 60–70% of
   the first step carries over.

Named needs are: a second app server, managed high availability, a CBSUA contract or IT-policy requirement, or
reporting tools.

**Never run PostgreSQL on the same EC2 server** (the Operator).

## Why not PostgreSQL first

| | PostgreSQL now | SQLite now, PostgreSQL later |
|---|---|---|
| Developer-weeks | **16–24** | **6–8**, then 6–9 if needed (12–17 in total) |
| Handlers | All become async: ~1,195 accesses to collections in 43 files, 463 `save()` calls | Stay synchronous; one transaction per request |
| Concurrency | Every check-then-write can race: receipt (OR), order-of-payment (OP) and MERF numbers, and seat limits | Node keeps handling one request at a time, as today |
| Tests (673, synchronous) | Need a PostgreSQL server or a fake; the check on the server cannot reach it | `:memory:` databases; the same speed |
| Dependencies | The `pg` driver (breaks the no-dependency rule), or ~1–2k lines of hand-written protocol client | None |
| Speed at CBSUA's size | No gain: each query ~10× slower than SQLite in the same process, plus the network | Fastest; 0.2 ms per durable write |
| Monthly cost (Singapore, estimates) | RDS: about US$68 (one zone) to US$110 (Multi-AZ) in total | About US$27–28 (about US$46 on a larger server for 20k students) |

**The key finding (Skeptic, Architect).** The risk was never PostgreSQL itself. It is the switch to async code that
PostgreSQL forces, because many of today's rules hold only because nothing pauses between a read and its write:

- `nextNumber` (`server/numbering.js:44-48`) reads the counter, then writes the next number;
- the seat check (`server/enrollment.js:125`) counts the seats taken, then adds the student.

If a pause comes between the read and the write, two cashiers can get the same receipt number, or two students the last
seat. ATLAS has already met this once: a single pause in Finance (a password hash) is enough for the `finSnap` rollback
to throw away receipts that other people saved meanwhile.

## What the panel agreed

1. **A narrow repository interface** (Architect, Tuner):
   - `get`, `byIndex` (indexed fields only), `insert`, `update`, `remove`, `transaction`;
   - a few named queries per area;
   - no general `find(predicate)`.

   Changing engine later swaps one adapter; the handlers only gain `await`. A test only lets direct `db.data` accesses go
   down.
2. **Rewrite the slow screens first, whichever engine** (Tuner). The slowness is in the handlers, not the storage: at 16k
   students, the admin's home figures make 192,768 passes over the data, the pending list 128,817, and the enrollment
   summary 92,170. Turned one-for-one into PostgreSQL queries, that is 10–100 s per page. A test runs every route on a
   1k- and a 4k-student test school and fails if the number of calls grows.
3. **One transaction per request; unique constraints on every number series; a test that interleaves two requests**
   (Skeptic, Architect). If PostgreSQL comes later: one global database lock per write (`pg_advisory_xact_lock`), slow
   work before the lock, and every check made before the lock repeated inside it.
4. **Schema changes only ever add**, and a rollback restores code, never data (Operator, Architect, Skeptic). Today
   `update.sh:90-92` copies the old data file back, which loses every write since the update and can reissue receipt
   numbers. Copies are made with `backup()`, never a plain `cp`, while the database is in WAL mode.
5. **Backups off the server, in an account CBSUA holds** (Operator, Guardian):
   - hourly copies to an S3 bucket with Object Lock, in a separate AWS account that CBSUA holds;
   - the server may only upload to it;
   - one rehearsed restore.

   This meets the recovery targets (at most 1 hour of data lost, back within 4 hours) without RDS.
6. **The PostgreSQL check runs in GitHub, not on the server** (Operator, Craftsman). A `services: postgres` container
   runs the contract tests. The server keeps its self-contained suite and installs only builds that passed. That
   replaces the unattended 10-minute auto-update with releases started from GitHub.

## Before any real CBSUA data goes in, on either engine

These repeat and extend the safeguards the owner deferred on 2026-11-30
(`../2026-11-cbsua-matrix-review/README.md`, "Deferred by the owner").

1. **Storage:**
   - off `db.json`, with one transaction per request;
   - the `finSnap` rollback bug fixed;
   - the 20k-student test passing.
2. **Deploys:**
   - auto-update turned off;
   - schema changes that only add;
   - rollbacks that never restore data.
3. **Backups:**
   - hourly, off the server, locked;
   - one restore rehearsed.
4. **Privacy (Guardian):**
   - government ID, bank and medical fields sealed; today `tin`, `sssNo`, `gsisNo`, `philhealthNo`, `pagibigNo` and
     `bankAccount` are stored in clear (`server/hris.js:70,76`);
   - the app's key moved off the data server (to SSM);
   - audit logs never trimmed;
   - the retention matrix signed;
   - the DPO's answer on AWS Singapore.
5. **Sign-in sessions** that survive a restart. Today every update signs everyone out.
6. **Node 22.5 or later on every server.** `node:sqlite` is missing in Node 18, and `deploy/aws/install-node.sh` quietly
   falls back to Node 18; that must fail loudly instead. Node 22 reaches end of life in April 2027: plan Node 24.

## Unresolved

- **Small collections kept in memory.** The Architect keeps them in memory for speed. The Skeptic and Tuner want a
  written size cap and an answer on stale copies with more than one app server.
- **"Checks repeated inside the lock"** still needs a test, not just a convention (Skeptic, Craftsman).
- **Erasure under locked backups.** Object Lock blocks erasure until the lock ends; the lock period still has to be
  matched to the 35-day limit and the erasure ledger (Guardian).
- **Reading versus administering.** LTDC's root login can still read everything (Guardian, Operator).
- **Timing.** With 6–8 weeks of work, the storage move ends mid-to-late January. A university-wide start on 2027-01-08
  no longer fits. The panel supports a pilot of at most 3,000 students once the 20k-student test passes (Strategist).

## Questions for the owner

1. **Is PostgreSQL a written CBSUA requirement** (terms of reference, contract, IT policy) or your own preference? Would a
   read-only PostgreSQL copy for reports satisfy whoever is asking? (Strategist, Architect)
2. **Does CBSUA require a managed database or a contractual uptime,** and will it sign the recovery targets (at most 1
   hour of data lost, back within 4 hours)? If yes, RDS joins the pilot's critical path, at about US$40–80 a month more.
   (Operator, Tuner, Skeptic)
3. **Is the January start fixed by contract,** or can the pilot begin in February once the storage move passes?
   (Strategist)
4. **Will CBSUA's DPO accept AWS Singapore,** and will CBSUA hold the locked backup account with two named people?
   (Guardian)
5. **Will every server move to Node 22.5 or later** (and Node 24 before April 2027), retiring any still on Node 18?
   (Craftsman)
6. **Do you accept giving up the 10-minute auto-update** for releases started from GitHub? (Operator)

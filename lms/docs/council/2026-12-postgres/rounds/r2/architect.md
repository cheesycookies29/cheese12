# Round 2 · Architect answers

## Q1 (Strategist): how much of a later PostgreSQL move does SQLite now pay for?

**About 60–70%.** Building on SQLite now creates everything below, and all of it carries over to PostgreSQL unchanged:

- the table-per-collection schema: `id` plus a JSON document, with the indexed columns pulled out;
- the repository layer, and the rewrite of the slow screens;
- the unit of work that replaces `finSnap` (`api.js:1311-1320`);
- the unique constraints;
- the sessions table;
- the cut-over, checked with counts and a SHA-256 per collection;
- backups taken as snapshots.

What it does not remove is the switch from synchronous to async: every caller still has to add `await` later.

**Sizing:**

| Path | Developer-weeks |
|---|---|
| SQLite now, with the repository layer and the slow-screen rewrites (the earlier "3 weeks" was the store alone) | about 6–8 |
| PostgreSQL later: the driver, the mechanical async conversion behind the repository, the write lock (Q3), contract tests on both backends, RDS set-up | about 6–9 more |
| Both, in sequence | about 12–17 |
| PostgreSQL now, done properly | about 16–24 |

The second half of the sequence is only spent if a named need appears, and the January pilot does not slip.

## Q2 (Operator): can every schema change only add?

**Yes, as a written rule enforced by a test**, with one honest exception: today's load-time migrations rewrite records in
place, and one deletes a field (`delete u.title`, `db.js:261`; also `migrateLeaveTypes`, `migrateApplications` and
`migrateRatings`, `db.js:262-264`).

The rule is **expand now, contract two releases later**:

- A release may add tables, columns and JSON fields, and write new data alongside the old.
- It never renames or drops anything the previous release reads.
- The database records a `schema_version` and a `min_code_version` (`PRAGMA user_version` plus a meta row; the same table
  works in PostgreSQL). Older code refuses to start only if it is below `min_code_version`.

Records are JSON documents, so most changes need no schema change at all, and the rule is cheap to keep. With it,
`update.sh` stops copying the data back (`update.sh:64,90-92`): a rollback restores the code only, and the snapshot taken
before the update is kept for disasters, never used for a routine rollback.

## Q3 (Skeptic): what keeps each request atomic once handlers are async on PostgreSQL?

**Neither option wholesale; two layers.**

1. **Keep today's behaviour exactly.** Every write request, and every timer (due dates, chat, leave reminders), runs in
   one transaction holding one global lock (`pg_advisory_xact_lock`). Node already handles one request at a time today,
   and the Tuner measured about 20 writes a second at peak against 3,600 commits a second, so a single writer is
   affordable. Unlike a lock inside the process, the database lock also works across several app servers. Two rules go
   with it:
   - slow work happens before the lock is taken (the password hash at `finance.js:442` is the example);
   - a transaction never spans any other `await`.
2. **Constraints as a safety net**, so a missed check-then-write becomes a refused request:
   - unique indexes on every number series (`nextNumber`, `numbering.js:38-49`): OR, OP, MERF, student and employee
     numbers;
   - `SELECT … FOR UPDATE` on the section row (or a trigger) for seat limits (`enrollment.js:125`, `:170`).

   Locks on individual rows can then replace the global lock route by route, only where measurements show it is needed.

**"Proof" cannot be exhaustive.** It rests on three things:

- (a) the global lock, which makes requests isolated by construction, not by review;
- (b) the constraints, listed against a register of the rules they protect;
- (c) the Craftsman's harness, which runs pairs of write routes with a forced pause at every repository call and checks
  the rules afterwards.

## Q4 (Tuner): a narrow repository interface?

**Yes; it is the core of my proposal.** The interface:

- `get(coll, id)`;
- `byIndex(coll, field, value)`, only on declared indexed columns;
- `insert`, `update(id, patch)`, `remove`, `transaction(fn)`;
- a few named queries per area, for example `enrollmentCountsBySection(termId, campusId)` or `pendingByCampus`.

There is no general `find(predicate)`, because a JavaScript function can never be pushed down into SQL. The slow screens
are rewritten once as named queries: `atCampus` (`enrollment.js:314`), the catalog (`:267`) and `figuresFor`
(`api.js:907`). Small collections stay in memory behind the same interface (with Map indexes), so callers never know
where the data lives.

Changing engine then swaps the adapter; the only change in the 43 calling files is adding `await`. I would not add the
`await`s in advance on the synchronous SQLite adapter: awaiting even a plain value pauses the request, which would bring
the interleaving risk to SQLite too. A test enforces the direction: direct `db.data` accesses may only go down. The
`Proxy` in `documents.js:79` goes first, because it hides those accesses from a search.

## Follow-up (to the Tuner)

Can `scan-count.mjs` become an `npm test` limit, with a maximum of repository calls and rows scanned per route on the
20k-student test school? Then a query-per-row loop cannot creep back after the slow screens are rewritten, whatever
engine is underneath.

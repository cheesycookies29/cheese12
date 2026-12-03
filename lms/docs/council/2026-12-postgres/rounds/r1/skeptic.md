# Round 1 · Skeptic (opening position)

**Recommendation.** PostgreSQL itself is not the main risk. The risk is the switch from synchronous to asynchronous code
that it forces. Many of the app's rules hold today only because nothing pauses between a read and its write. A
PostgreSQL driver puts a pause (`await`) before every read, and each of those rules can then break without any test
failing.

**Why.**

- **Number series.** `nextNumber` reads the counter, skips numbers already used, then writes `c[key] = n`
  (`server/numbering.js:44-48`). If that read pauses, two cashiers can get the same order-of-payment number.
- **Seat counts.** `seatsTaken(...) >= section.capacity` (`server/enrollment.js:125`, again at `:170`) works the same
  way: two students can take the last seat.
- **This has already happened once.** Only 27 routes are async, yet the single pause in `finance.js:442/452` (hashing a
  password) is enough for the `finSnap` rollback (`api.js:1311`, restored at `:1320`) to throw away receipts that other
  people saved in the meantime.
- **The rollback has gaps.** `finSnap` only restores `fin*` collections. `makeOrder` (`fees.js:749-773`) changes
  `ordersOfPayment` and `counters`, which are never rolled back.
- **Half-done changes.** Outside Finance, a handler that calls `fail()` after changing something leaves the change in
  memory, and the next request's `save()` writes it to disk. With an in-memory copy written through to PostgreSQL, that
  half-done change would stay in memory but never reach the database, so the two would quietly disagree until a
  restart.

**Risks if ignored:**

- **Critical: duplicate or skipped numbers, and overfull sections.** Duplicate or missing OR, OP and MERF numbers break
  COA's gap-free numbering. None of the 673 tests would catch it, because they all run on the synchronous `memoryDb()`
  (`db.js:310`).
- **High: restore and rollback.**
  - `/api/admin/restore` (`api.js:714-729`) swaps the whole document in memory in one step. In PostgreSQL it becomes
    emptying and refilling about 147 tables, which must happen in one transaction, or a failure halfway leaves a mixed
    database.
  - Rolling back a deploy copies `db.json` back (`deploy/aws/update.sh:64,91`), losing every write since the update.
    Once an automatic deploy every 10 minutes has changed the schema, there is no file to copy back at all.
- **High: whose code talks to the database.**
  - A hand-written client means owning security-critical code: SCRAM-SHA-256 sign-in, TLS (RDS requires it), bound
    parameters (escaping strings by hand invites SQL injection), reading `numeric` amounts without losing centavos to
    floating point, and recovering a connection after an error inside a transaction.
  - The `pg` driver brings about 10 more packages. `update.sh` has no `npm ci` step, and the tests run without a network
    (`unshare -n`, line 51), so the check before each deploy would never test PostgreSQL.
  - If `pg` is chosen: keep a pinned copy in the repository, check its hashes, and never run install scripts.
- **Medium: the cut-over.** Writes must stop during the copy, with a count and a SHA-256 check for each collection. The
  sealed fields (`secrets.js`) must move as unreadable blobs, with their keys. Sign-in sessions (`auth.js:273`) are
  already lost on every restart, so they add no new risk.

**By comparison.** `node:sqlite` (`DatabaseSync`) is synchronous, so Node's single thread keeps handling one request at
a time. Wrapping each handler in a transaction then fixes `finSnap`, and `numbering.js` and the seat checks stay
correct without being rewritten. Its own risks: it is still marked experimental, and it runs on one server only.

**Needed from others:**

- **Architect:** a unique constraint on every number series, and one transaction per request.
- **Craftsman:** a test harness that deliberately interleaves two requests.

**Verdict.** Moving everything to PostgreSQL is feasible, but it is the riskiest order to do things in. Move to
synchronous `node:sqlite` first, with one transaction per request and unique constraints. Treat PostgreSQL as a later,
separate step that begins by rewriting every check-then-write for concurrency.

**Question to the Architect.** Once handlers are async against PostgreSQL, what keeps each request atomic and isolated
across the roughly 650 places that touch `db.data` directly? One global async lock, which serialises everything and
throws away what PostgreSQL offers? Or row locks and constraints for each rule, which means rewriting every handler? And
how would we prove that no check-then-write was missed?

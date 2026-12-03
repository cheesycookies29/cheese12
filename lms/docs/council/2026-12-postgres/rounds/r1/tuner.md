# Round 1 · Tuner (opening position)

**Recommendation.** PostgreSQL is feasible, but at CBSUA's size it makes nothing faster than `node:sqlite`: each query
costs about 10× more, plus the network, and every handler becomes async. Use SQLite now, and keep PostgreSQL for later.
Whichever engine is chosen, the slow screens must be rewritten first.

**Measured** on this 4-core machine, with scratch files only; nothing in the repository changed.

- **One query, the same data (20.3k users, 101.5k enrollments):**
  - Today's in-memory arrays: a user lookup takes 1.5 ms (a linear `find`); one student's enrollments take 6.0 ms (a scan
    of the whole collection).
  - `node:sqlite`, in the same process: 0.003 ms by key, 0.008 ms for one student's enrollments.
  - Local PostgreSQL 16 over TCP (pgbench, a C client with no Node driver cost): 0.039 ms for `SELECT 1`, 0.046 ms by key,
    0.056 ms for one student's enrollments.
  - RDS adds an estimated 0.2–0.5 ms per round trip (not measured).
- **Saving a change:**
  - SQLite (WAL mode, full sync): 0.20 ms per transaction.
  - Local PostgreSQL: 0.33–2.2 ms per commit; 3,600 commits a second with 8 clients.
  - Today's whole-file save: 485 ms.
  - Both engines have over 100× the headroom a quiz-window peak needs (about 20 writes a second).
- **The real risk is query count.** I counted every pass over a `db.data` collection in each GET request
  (`scan-count.mjs`):
  - The student home page stays at 57 passes at any size.
  - The admin screens grow with the data. At 16k students and 92k enrollments:
    - `/api/admin/enrollments/summary`: 92,170 passes. `atCampus` (`server/enrollment.js:314`) runs `sections.find` once
      per enrollment.
    - The pending list: 128,817 passes.
    - The admin's `figuresFor` (`server/api.js:907`): 192,768 passes.
    - The catalog: 41,349 passes. Line 267 runs `enrollments.find` once per section.
  - Turning each pass into a query: 192k queries × 0.04 ms = 7.7 s on the same machine, and 40–100 s at RDS round-trip
    times.
  - Reading a whole collection and filtering it in JavaScript is also slow: all enrollments take 161 ms in PostgreSQL and
    245 ms in SQLite, including parsing, against 1–6 ms today.
- **Keeping an in-memory copy (written through to the database) keeps today's speed, including today's 17–31 s
  screens.** Those slow loops are in the handlers, not the storage. The copy also needs to know which records changed,
  which `save()` cannot tell it today. It ties ATLAS to one process, which throws away PostgreSQL's main advantage, and
  it keeps all the data in memory on a 2 GB t3.small.
- **Connection pooling is not a limit.** A pool of about 10 connections covers the load (3,600 durable writes and over
  150k reads a second measured). RDS db.t4g.small allows about 200 connections.

**Risks if ignored:**

- Admin screens taking 10–100 s to load if each pass becomes a query.
- Async handlers interleaving at every pause, so every write path needs locks and transactions (the `finSnap` bug,
  everywhere).
- PostgreSQL on the same t3.small competing for 2 GB with a Node process that holds a copy of the data.

**Needed from others:**

- **Architect:** a narrow repository interface with indexed lookups.
- **Craftsman:** a 20k-student CI test with limits on the number of passes.

Scratch files, in `/tmp/claude-0/-home-user-cheese12/0435fd19-bdd9-5f73-ab09-e6d1a14862e0/scratchpad/council-pg/`:
`mem-vs-sqlite.mjs`, `scan-count.mjs`, and the pgbench scripts in `sql/`.

**Verdict.** PostgreSQL is feasible but brings CBSUA no speed. Cut over to `node:sqlite` behind a repository layer now.
Rewrite the slow O(N²) handlers, which has to happen whichever engine is chosen. Move to PostgreSQL only when ATLAS needs
a second app server or managed high availability.

**Question to the Architect.** Will the new store be a narrow repository interface that handlers call (by id, by index,
a few named joined queries)? Then the slow screens are rewritten once as indexed queries, and a later move from SQLite
to PostgreSQL swaps an adapter instead of touching the 30k lines of `db.data` call sites twice.

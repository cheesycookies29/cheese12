# Round 1 · Craftsman (opening position)

**Recommendation.** First put a synchronous repository layer in front of `db.data`, one collection at a time, backed by
`node:sqlite` (`':memory:'` in tests). Add PostgreSQL later as a second backend behind that layer, not as a rewrite now.

**Why.** The tests are fast and self-contained only because the store is synchronous: `memoryDb()`
(`server/db.js:310-322`) saves nothing, and every test builds on it through `setup()` (`test/support.js:14`).

How much code depends on that:

- **Call sites:** 1,195 accesses to collections, in 43 of the 94 server files, through `db.data.`, `data().`, `D()`,
  `d()` and, in one module, a `Proxy` (line 79).
- **Patterns:** 214 `.filter`, 150 `.find`, 90 `.push`, 56 `.some`, 18 `.splice`. Most writes change a record found in
  memory and then call `save()` (463 calls): find it, change it, save everything. There is no record of what changed,
  so no adapter can see which records to write.
- **Pauses today:** the whole server has 89 `await`s. PostgreSQL has no synchronous Node client, so most handlers that
  touch those 1,195 sites would become `async`, which spreads the `finSnap` bug (`server/api.js:1311,1320`) from Finance
  to every module.

**What happens to the tests and the deploy check:**

- **The suite today:** 673 tests in 127 s here (661 passed; 12 failed in this sandbox). Three database-heavy files (34
  tests) took 2.4 s.
- **With `node:sqlite`:** an in-memory database with 1,000 inserts took 2.9 ms. Speed stays the same, and `setup()`
  keeps its signature.
- **With PostgreSQL, the check in `update.sh` breaks.** The tests run as `nobody`, with an empty environment, under
  `unshare -n` (`deploy/aws/update.sh:43-50`). They would need a PostgreSQL role for `nobody`, reached through a local
  socket, on the same server that holds production data.
- **Every developer machine and every CI run** would need a PostgreSQL server.
- **A fake PostgreSQL** would test the fake, not the SQL.

**Risks if ignored:**

- **Node 18 servers.** `test/node-compat.test.js:1-5` says some servers still run Node 18. `node:sqlite` needs Node 22.5
  or later, and still prints an experimental warning on v22.23. Without a feature check and a JSON fallback, those servers
  stop installing updates (as happened with `zlib.crc32` in November).
- **A big-bang async rewrite:** 1,195 sites changed at once, with no record of what changed, leaves partial writes that
  nobody can test.
- **Two patterns at once:** half `db.data`, half repository, with no rule stopping new direct access.

**Needed from others:**

- **Architect:** the repository interface: `get`, `find(where)`, `insert`, `update(id, patch)`, `transaction(fn)`.
- **Operator:** whether the update check can test a real backend somewhere other than the production server.

**Plan:**

1. A `repo(collection)` layer over today's arrays.
2. Move modules one at a time, starting with the `fin*` collections and `transaction()`.
3. A test that counts direct `db.data` accesses, which may only go down.
4. Every repository contract test run against both backends.

**Verdict.** PostgreSQL is feasible, but it costs an async rewrite of the whole codebase and breaks the self-contained
check before each update. Build a synchronous repository layer on `node:sqlite` now, so PostgreSQL can be added behind
it later.

**Question to the Operator.** Can the check before each update (`deploy/aws/update.sh`: tests as `nobody`, no network)
ever reach a PostgreSQL database, local or RDS, without being able to see production data? If not, how would a
PostgreSQL build be checked before it installs itself?

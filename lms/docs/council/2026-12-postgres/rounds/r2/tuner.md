# Round 2 · Tuner's follow-up answer (to the Architect)

**Can `scan-count.mjs` become an `npm test` limit? Yes, and it is cheaper to run once the counting lives in the
repository adapter.**

- **How it works:** every adapter (in memory, SQLite, later PostgreSQL) counts two things per request: repository calls,
  and rows touched (rows returned by `get` and `byIndex`, rows examined by a named query, which SQLite and PostgreSQL can
  report). A test calls each listed route as a student, a teacher, the registrar and an administrator, and checks the
  limits per route.
- **Not my script as it is:** it wraps every array in a `Proxy`, which slowed the catalog to 186 s (against 31.6 s
  without it). The call counts it produced are right; its timings are not usable.
- **The strongest check needs no 20k students:** run every route on two test schools, of about 1k and 4k students, and
  fail if the number of calls changes between them. A query-per-row loop shows up as growth with data size, exactly as
  `atCampus` went from 1,162 calls at 274 users to 11,530 at 2k and 92,170 at 16k. This works on any engine.
- **Cost:** about 5–15 s in `npm test` if both test schools are built once and shared, which keeps the update check on
  the t3.small light. The full 20k-student run, which also checks timings, goes in the GitHub workflow beside the
  PostgreSQL contract tests.
- **Sensible limits:**
  - repository calls identical on both test schools, for every route;
  - about 25 calls for the student and teacher home pages and `figuresFor`; about 40 for admin dashboards;
  - rows touched at most about twice the rows returned, plus 500. List pages return at most 200 rows, so reading a whole
    collection fails;
  - on the 20k test school in CI: about 200 ms per screen and 50 ms per write. Reported, but not blocking, because shared
    CI machines make timings noisy.

**Does the Architect's answer satisfy me?** Yes on the shape: no `find(predicate)`, the slow screens rewritten once as
named queries, and an engine change that only swaps the adapter. Three things remain:

1. **A written size limit.** "Small collections stay in memory" needs a cap of a few thousand rows, enforced by the same
   test, or `users` and `studentProfiles` slip in and whole scans come back by the side door.
2. **Paging.** `byIndex` on a common value such as `status` can return 100k rows, so list routes need paging (the
   200-row cap above).
3. **Query plans checked on both engines.** In my benchmark, SQLite's JOIN for the pending list took 56.6 ms, while a
   loop of key lookups took 16.0 ms. Declared indexes do not guarantee a good plan.

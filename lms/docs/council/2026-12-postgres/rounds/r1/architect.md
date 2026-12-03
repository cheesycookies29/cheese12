# Round 1 · Architect (opening position)

**Recommendation.** PostgreSQL is feasible: the data is already shaped for tables. What makes it hard is the way the
code runs. Build a PostgreSQL-shaped schema on `node:sqlite` now, and move to PostgreSQL later only if hosting calls for
it.

**The data.** Every collection is already an array of records keyed by `id` (`server/db.js:1-3`; `emptyData()`,
`db.js:110-209`), so the schema is mechanical:

- one table per collection, `(id text primary key, doc jsonb)`, plus extracted, indexed columns (`studentId`, `termId`,
  `sectionId`, `campusId`);
- the settings objects in one key/value table;
- the sealed fields stored as the ciphertext they already are, with the keys staying in the app (`secrets.js`);
- uploaded files staying on disk, or moving to S3;
- sign-in sessions (`auth.js:273`, a `Map`) becoming a table under either store.

**The code.** This is where the cost is.

- Handlers work on a synchronous `data()` and change arrays in place (`fees.js:43-44`).
- Across `server/` there are about 142 `.filter`, 129 `.find`, 64 `.push` and 18 `.splice` calls directly on
  `db.data`/`data()` collections, 463 `save()` calls, and about 159 helpers that take the whole data object.
- Migrations run on the whole object in memory (`normalize`, `db.js:236-273`), and so do the restore functions
  (`api.js:714-731`, `chat.js:1198`, `notifications.js:127`).

Node has no synchronous PostgreSQL client, so every read becomes an `await`, and every handler pauses mid-logic. That
is the bug behind `finSnap` (`api.js:1311-1320`, triggered by `finance.js:441-443`), spread to every module.

There are two ways to do it:

- **(A) Keep the data in memory and write changes through** (changed records committed in one transaction after the
  handler). Handlers stay synchronous; about **4–6 developer-weeks**. It does not fix the memory limits (~512 MB for
  `JSON.stringify`, and everything loaded at start-up), so PostgreSQL becomes an expensive file.
- **(B) Real queries.** Handlers become async, with a transaction per request (`AsyncLocalStorage`, already imported at
  `api.js:27`), and the 673 tests written for the synchronous `memoryDb()` (`test/support.js:14`) are rewritten. About
  **16–24 developer-weeks**.

Both need `pg` (which breaks the no-dependency rule), or a hand-written client for PostgreSQL's network protocol with
SCRAM authentication and TLS: about 1–2k lines of security-critical code to own.

`node:sqlite`'s `DatabaseSync` keeps handlers synchronous. Each request commits as one transaction (`BEGIN
IMMEDIATE…COMMIT`) right after its handler, with no `await` in between, and tests run on `:memory:`. The earlier
council's two-tier plan (`docs/council/2026-11-cbsua-modules/rounds/r2a/architect.md`) is about **6–8 developer-weeks**.
Its schema ports to PostgreSQL later: JSON becomes JSONB, and only the repository layer has to turn async, not 67
files.

**Risks if ignored:**

- Making handlers async without transactions multiplies interleaving bugs and breaks COA's gap-free numbering.
- Way (A) on PostgreSQL still hits the memory and start-up limits at 20k students.
- Running two stores side by side means backups that disagree.

**Verdict.** PostgreSQL is feasible but costs about 3× `node:sqlite` for this codebase. Build on `node:sqlite` now, with
a PostgreSQL-ready schema and a repository layer, and move to RDS later if hosting or high availability needs it.

**Question to the Operator.** Do CBSUA's IT policy or availability needs require a separate managed database for the
January pilot (RDS with Multi-AZ and point-in-time restore)? Or can one EC2 server with one SQLite file, `backup()` and
an hourly copy to S3 meet the recovery targets you set at the last council?

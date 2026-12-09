# ATLAS on PostgreSQL: design

**Status:** **parked by the owner on 2026-12-09.** Not approved and not rejected; nothing is built. ATLAS stays on
`db.json` and the no-dependency rule in `CLAUDE.md` is unchanged. To resume, re-check section 2 (the inventory) against
the code of the day, then re-date the phases in section 11. **Date of the draft:** 2026-12-05.

**Owner's decisions (2026-12-05):**
- PostgreSQL is the database (the council's alternative, `node:sqlite` first, is not taken);
- the `pg` driver, pinned and committed to the repository;
- Amazon RDS, in a single Availability Zone.

**Inputs:**
- the council of 2026-12-03 ([../../council/2026-12-postgres/](../../council/2026-12-postgres/README.md)). Every
  safeguard it set is kept here; only the order changes (straight to PostgreSQL, no SQLite step);
- the earlier councils on storage (`../../council/2026-11-cbsua-modules/`) and hosting (`../../council/2026-11-aws-move/`);
- an inventory of the code as it is today (section 2).

**Still open:**
- the pilot date: the plan below reaches a pilot in April–May 2027;
- the questions for CBSUA in section 13.

---

## 1. Goals and limits

**Goals**

1. Every record ATLAS keeps lives in PostgreSQL, with one transaction per request. This covers everything in `db.json`
   today, plus sign-in sessions and the audit trail.
2. **No change in behaviour:**
   - the same screens, rules, numbers and messages;
   - every number series stays gap-free and unique (COA);
   - no request ever sees another request's half-done work.
3. **Performance at CBSUA's size:** at 20,000 students and 100,000 enrollments, every screen answers in under 200 ms and
   every save in under 50 ms.
4. **Recovery:**
   - at most 5 minutes of data lost (RDS point-in-time restore);
   - back in service within 4 hours;
   - copies kept in an AWS account that CBSUA holds and LTDC cannot delete from.
5. **The privacy safeguards** (Guardian): sealed government IDs, the app key off the database, audit logs never trimmed.

**Not in this design**

- Moving uploaded files to S3: they stay encrypted on the server's disk and are backed up (section 9.4).
- More than one app server. The design does not block it (section 6.5), but it is not built.
- Multi-AZ: the owner chose a single zone. Upgrading later is a setting, not a redesign.
- A reporting copy: the read-only database role (section 9.2) is enough for reports to start.

## 2. Where ATLAS is today

- **One object in memory.**
  - `server/db.js` `openDb()` loads `data/db.json` at start-up into one object.
  - Every handler reads and changes its arrays in place, **synchronously**, then calls `save()`, which rewrites the whole
    file (463 calls).
- **Size of the data:** 96 collections (arrays of records with an `id`) and 16 settings objects (`settings`, `modules`,
  `roleOverrides`, `counters`, `hrSettings`, `ldSettings`, `perfSettings`, `clearanceSettings`, `dueAlertsSent`,
  `academicSettings`, `feeSettings`, `finSettings`, `finCounters`, `chatSettings`, `docSettings`, `version`).
- **Where the data is touched:**
  - about 1,195 accesses to collections, in 43 of the 94 server files;
  - 214 `.filter`, 150 `.find`, 90 `.push`, 56 `.some` and 18 `.splice` (Craftsman);
  - also through module helpers (`rows()`, `apps()`, `D()`) and one `Proxy` (`server/documents.js:79`).
- **The busiest collections**, with their most common lookup fields:

  | Collection | Uses | Looked up by |
  |---|---|---|
  | `users` | 348 | `id`, `role`, `status`, `username`, `employeeId` |
  | `employees` | 259 | `id`, `campusId`, `status` |
  | `documents` | 209 | `folderId`, `id` |
  | `sections` | 165 | `teacherId`, `termId`, `campusId` |
  | `requests` | 163 | `kind`, `employeeId`, `status` |
  | `enrollments` | 83 | `studentId`, `sectionId`, `status`, `termId` |
  | `timeEntries` | 45 | `employeeId`, `date`, `type` |
  | `finDvs` | 41 | `status`, `orsId`, `payeeId` |

  The full table comes from the inventory script and is checked again in Phase 1.
- **Writes are not atomic across modules.**
  - Finance alone snapshots the `fin*` collections and restores them on failure (`server/api.js:1311,1320`), with a known
    bug: a pause in a handler lets the restore throw away other people's receipts.
  - Everywhere else, a handler that fails part-way leaves its changes in memory.
- **Number series:**
  - `nextNumber` (`server/numbering.js:39-50`): `studentNo`, `employeeNo`, `documentRequest`, `appointment`,
    `orderOfPayment`, `merf`, `ldApplication`, kept in `counters`;
  - Finance's `nextNo` (`server/finance.js:106-112`): DV, JEV, ORS and the rest, kept in `finCounters`;
  - O.R. booklets.

  Each reads the counter, then writes it, with nothing in between.
- **Tests:** 673 tests on the synchronous `memoryDb()` (`test/support.js:14`). The server runs them before installing
  an update (`deploy/aws/update.sh`), as `nobody`, with no network.
- **Outside `db.json`:**
  - uploaded files on disk (`data/files`, `documents`, `forms`, `applicant-files`, `chat-files`), each store
    encrypted;
  - the audit chain (`server/audit.js`);
  - sign-in sessions in memory (`server/auth.js:273`), lost on every restart;
  - app keys in `data/` next to the data (`server/secrets.js:28-32`).

## 3. The shape of the change

```
handlers ──► repository (one narrow interface) ──► adapter ──► PostgreSQL (RDS)
                                                  └► memory adapter (tests, development)
```

Two rules drive everything:

1. **Handlers never touch storage directly.** They call the repository, which has no general `find(predicate)`.
2. **Every request is one transaction.** Writes run under one database-wide lock, so requests behave exactly as they do
   today (one at a time).

The work comes in two big steps (section 11). **Step 1** puts the repository in front of today's in-memory data, with
the code still synchronous, and ships it. **Step 2** makes the repository async and adds the PostgreSQL adapter.
Splitting it this way means the risky part (moving 1,195 accesses) lands and is tested before the engine changes.

## 4. The schema

### 4.1 One table per collection

Every collection becomes a table with the same shape:

```sql
CREATE TABLE atlas.enrollments (
  id          text PRIMARY KEY,
  doc         jsonb NOT NULL,                 -- the record exactly as ATLAS keeps it today
  rev         bigint NOT NULL DEFAULT 1,      -- bumped on every update (for the cache, section 6.5)
  updated_at  timestamptz NOT NULL DEFAULT now()
);
-- Indexes on the fields the code looks up by (from the inventory, checked per collection in Phase 1):
CREATE INDEX enrollments_student ON atlas.enrollments ((doc->>'studentId'));
CREATE INDEX enrollments_section ON atlas.enrollments ((doc->>'sectionId'));
CREATE INDEX enrollments_term_status ON atlas.enrollments ((doc->>'termId'), (doc->>'status'));
```

- **Why JSON documents and not normalised tables:** records keep exactly today's shape, so the 96 collections move without
  remodelling, and the restore validators (`restore*` in each module) keep working on documents. Most schema changes
  then need no DDL at all (section 7).
- **Indexes are expressions on `doc`**, so ATLAS never has to keep a copy of a field in sync.
- **A field gets an indexed column only when two things are both true:** reports need it, and an expression index is not
  enough (for example a numeric range). It is a generated column (`GENERATED ALWAYS AS (...) STORED`), never written by
  the app.
- **Money:** amounts stay as they are today inside `doc` (numbers in pesos with two decimals). The named queries that add
  money up do it in `numeric`, never in `float`.

### 4.2 Settings

The 16 settings objects go in one table:

```sql
CREATE TABLE atlas.kv (key text PRIMARY KEY, value jsonb NOT NULL, rev bigint NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now());
```

The counters (`counters`, `finCounters`) move to their own table, so that a number is issued in one row update
(section 6.3):

```sql
CREATE TABLE atlas.counters (series text, period text, value bigint NOT NULL, PRIMARY KEY (series, period));
```

### 4.3 Tables that are new or changed in role

| Table | Holds | Notes |
|---|---|---|
| `atlas.sessions` | sign-in sessions (today in memory, `server/auth.js:273`) | updates and restarts no longer sign everyone out; expired rows swept hourly |
| `atlas.audit_log` | every change and sign-in (`auditLog`, `finAudit`, `settingsLog`, and the entries `server/audit.js` writes) | append-only: the app role cannot `UPDATE` or `DELETE` it; never trimmed (today Finance keeps 30,000, `server/finance.js:102`, and Academic 20,000) |
| `atlas.meta` | `schema_version`, `min_code_version`, the time of the last import | section 7 |
| `atlas.erasures` | the erasure ledger (who or what was erased, when, why) | replayed after any restore (Guardian) |

### 4.4 Rules the database enforces (the register of invariants)

These are written as unique indexes or checks, so that a missed check-then-write is refused rather than saved:

| Rule | Constraint |
|---|---|
| A username is unique | `UNIQUE ((lower(doc->>'username')))` on `users` |
| Each number series is unique: OP, MERF, LD, document request, appointment, student and employee numbers; DV, JEV, ORS and O.R. numbers per fund and booklet | `UNIQUE` on `doc->>'no'` (or the series field), scoped as the series is scoped |
| One IDP per employee per year | `UNIQUE ((doc->>'employeeId'), (doc->>'year'))` on `ldIdps` |
| One open clearance per employee | `UNIQUE ((doc->>'employeeId')) WHERE doc->>'status' = 'open'` |
| One registration per student per term | `UNIQUE ((doc->>'studentId'), (doc->>'termId'))` on `registrations` |
| A section never goes over its capacity | checked inside the write lock, and again by a deferred constraint trigger on `enrollments` |
| A training never goes over its slots | checked inside the write lock |

The register lives at `lms/docs/design/2026-12-postgres/invariants.md`. Phase 1 completes it, starting from every
`fail(...)` that guards a duplicate or a limit, and every row has a test.

## 5. The repository

### 5.1 The interface

```js
// Reads
repo.get(coll, id)                         // one record or null
repo.byIndex(coll, field, value, opts)     // only on declared indexes; opts: { orderBy, limit (≤ 200), after }
repo.count(coll, field, value)
repo.all(coll)                             // only for collections declared "small" (section 6.5)
repo.kv.get(key)
repo.q.<name>(...args)                     // named queries per area, e.g. q.enrollmentCountsBySection(termId, campusId)

// Writes: only inside a transaction
await repo.tx(async (t) => {
  t.insert(coll, record)
  t.update(coll, id, patch | (record) => record)
  t.remove(coll, id)
  t.kv.set(key, value)
  t.nextNumber(series, period)             // section 6.3
})
```

- **No `find(predicate)`.** A JavaScript function cannot be turned into SQL, so it would read the whole table.
- **Lists are paged at 200 rows at most.** A screen that needs more uses a named query that counts or sums in the
  database.
- **The repository records every call and every row touched in a request,** for the tests in section 8.3.

### 5.2 Named queries

The slow screens are rewritten once, as named queries:

| Screen | Today (16k students) | Becomes |
|---|---|---|
| Enrollment summary (`server/enrollment.js:314`, `atCampus`) | 92,170 passes | `q.pendingByCampus` |
| Pending list | 128,817 passes | the same, paged |
| Home figures (`server/api.js:907`, `figuresFor`) | 192,768 passes | `q.homeFigures(userId)` and per-system counts |
| Catalog (`server/enrollment.js:267`) | 41,349 passes | `q.enrollmentCountsBySection(termId, campusId)` |

Every named query has its query plan checked on PostgreSQL with the 20k-student test school (`EXPLAIN`): no sequential
scan of a large table. The Tuner's measurements showed a JOIN can be slower than a loop of key lookups, so the plan is
checked, not assumed.

### 5.3 Two adapters

- **Memory** (`server/store/memory.js`): today's arrays with Map indexes. It is the default for unit tests and local
  development, so the 673 tests keep running without a database.
- **PostgreSQL** (`server/store/pg.js`): the `pg` pool, the transactions and the lock.

The same **contract tests** (`test/store-contract.test.js`) run against both adapters: CRUD, indexes, paging, the
constraints, transactions that commit and roll back, the lock.

## 6. Transactions and concurrency

### 6.1 One transaction per request

- **Every write request** runs as `BEGIN; SELECT pg_advisory_xact_lock(<ATLAS>); …; COMMIT`. Timers count too (due
  dates, leave reminders, chat sweeps, backups).
- **The global lock keeps today's behaviour exactly.** Writes happen one at a time, as Node runs them today. At CBSUA's
  peak of about 20 writes a second against 3,600 commits a second measured, a single writer has room to spare (Tuner).
- **The lock is the database's, not the process's,** so it still holds if a second app server is ever added.
- **Read requests** (GET) run in a read-only `REPEATABLE READ` transaction, with no lock: each sees one consistent
  moment.
- **A failure anywhere rolls back everything.** The `finSnap` copy-and-restore goes away, and with it its bug.

### 6.2 What may not happen inside the lock

- **Slow work happens before the transaction starts:** password hashing (`server/finance.js:442`), encrypting uploaded
  files, PDF conversion, any call to another service.
- **The only pauses inside a transaction are repository calls.** This is enforced in code, not left to habit:
  - the slow helpers (hashing, `files.save`, conversions) refuse to run inside a transaction (`AsyncLocalStorage`
    marks it);
  - any check made before the transaction is made again inside it. The pattern is a two-phase handler: *prepare*
    outside, *apply* inside, where *apply* re-reads what it depends on.
- **Timeouts:**
  - `lock_timeout` 5 s: a request waiting longer fails cleanly;
  - `statement_timeout` 15 s;
  - `idle_in_transaction_session_timeout` 30 s: a crashed request releases the lock;
  - an alert fires when lock waits pass 2 s (section 9.5).

### 6.3 Number series

`t.nextNumber(series, period)` is one statement inside the transaction:

```sql
INSERT INTO atlas.counters (series, period, value) VALUES ($1, $2, $3)
ON CONFLICT (series, period) DO UPDATE SET value = atlas.counters.value + 1
RETURNING value;
```

- **The starting value ($3)** is today's `seed()`, the highest number already used, worked out once on first use.
- **Rollbacks:** a number used by a transaction that later rolls back is rolled back with it, so there are no gaps.
- **Duplicates:** the unique index (section 4.4) refuses a duplicate even if a bug skips the counter.

### 6.4 Async handlers

Handlers become `async` and `await` the repository. The router already supports async handlers (27 routes are async
today). The change is mechanical once Step 1 has moved every access behind the repository, and it is done **behind the
memory adapter first** (made async in Step 2a), so the whole suite tests the async version before PostgreSQL is
plugged in.

### 6.5 What stays in memory

Only collections declared **small** (under 5,000 rows, enforced by a test) and that change rarely may be cached in the
app:

- `campuses`, `terms`, `programs`, `courses`, `colleges`, `leaveTypes`, `activityTypes`, `finAccounts`;
- the settings in `kv`.

The cache refreshes itself:

- every write to a cached table bumps one `atlas.kv` row (`cache_version`) in the same transaction;
- each request compares the version it holds with the database's, one cheap read, and reloads if they differ;
- the cache is filled only **after** a commit, so a rolled-back change never reaches it.

This resolves the Skeptic's and Tuner's tension, and stays correct with more than one app server.

## 7. Schema changes and versions

- **Migrations** are files in `lms/server/migrations/NNNN-name.sql` (or `.js` for data changes).
  - They run at start-up, under the same advisory lock, each in its own transaction, and are recorded in
    `atlas.schema_migrations`.
  - A migration that cannot run in a transaction (`CREATE INDEX CONCURRENTLY`) is marked so, and written so it can be
    re-run safely.
- **Changes only ever add** (expand now, contract two releases later):
  - a release may add tables, columns, indexes and JSON fields, and write new data alongside the old;
  - it never drops or renames anything the previous release reads;
  - a test fails the build if a migration outside `migrations/contract/` contains `DROP`, `RENAME` or `ALTER … TYPE`.
- **Versions:** `atlas.meta` keeps a `schema_version` and a `min_code_version`. A release refuses to start only if it is
  older than `min_code_version`. A release that raises `min_code_version` is always a separate release from the one that
  needs the change.
- **Today's in-place migrations** (`normalize()`, `server/db.js:236-273`, for example `delete u.title`) become data
  migrations that add, and never delete, in the same release as the import.
- **Rollback restores code only, never data.** `update.sh` stops copying the data file back (`update.sh:64,90-92`). The
  snapshot taken before an update is for disasters, not routine rollbacks.

## 8. Tests

### 8.1 The suites

| Suite | Runs where | Store |
|---|---|---|
| The 673 existing tests (made async in Step 2a) | developers, GitHub, the server before installing | memory adapter |
| Store contract tests | GitHub (PostgreSQL service container), developers with Docker | memory **and** PostgreSQL |
| The invariant register (one test per rule) | GitHub | PostgreSQL |
| Concurrency harness (pairs of write routes, a forced pause at every repository call) | GitHub | PostgreSQL |
| Call-count limits (section 8.3) | everywhere | memory, counting calls |
| 20k-student timings and query plans | GitHub (nightly, and before each release) | PostgreSQL |
| The import round trip (`db.json` → PostgreSQL → export → identical) | GitHub, then on CBSUA's sample | PostgreSQL |

### 8.2 The check before each update

Following the Operator and Craftsman:

- the server keeps running the self-contained suite on the memory adapter, without a network;
- the PostgreSQL suites run in GitHub (`.github/workflows/atlas-update.yml`, a `services: postgres` container with the
  same major version as RDS);
- the server installs a build only if that workflow passed for its commit.

The unattended 10-minute timer is replaced by releases started from the workflow.

### 8.3 Keeping the slow screens fixed

- **Growth test:** every listed route runs as a student, a teacher, the registrar and an administrator, on a 1k- and a
  4k-student test school. The number of repository calls must be **the same** on both; a query-per-row loop shows up as
  growth.
- **Limits:** about 25 calls for the home pages and `figuresFor`, about 40 for admin dashboards, and rows touched at most
  twice the rows returned plus 500.
- **Direct access may only go down:** a test counts direct `db.data` accesses. During Step 1 the count may only go down;
  from Step 2 it must be 0. The `Proxy` in `server/documents.js:79` is moved first, because it hides accesses from the
  count.

## 9. Infrastructure

### 9.1 RDS

| Setting | Value |
|---|---|
| Engine | PostgreSQL 17 (the newest major version RDS supports at build time; the same version in the GitHub service container) |
| Instance | db.t4g.small, **single-AZ** (owner's decision), in ap-southeast-1 (Singapore) |
| Storage | gp3, 20 GB, autoscaling to 100 GB |
| Encryption | a customer-managed KMS key; snapshots can then be copied to the CBSUA account |
| Network | not publicly accessible; a DB subnet group over two subnets of the default VPC; a security group allowing 5432 **only** from the app server's group (`WebSecurityGroup`, `deploy/aws/lms-ec2.yaml:78`) |
| TLS | `rds.force_ssl = 1`; the app verifies the RDS certificate (`verify-full` with the AWS RDS CA bundle) |
| Backups | automated, kept 35 days; point-in-time restore to within about 5 minutes |
| Parameters | `statement_timeout`, `lock_timeout` and `idle_in_transaction_session_timeout` as in 6.2; `log_min_duration_statement` 500 ms; `pgaudit` for reads and DDL by any role other than the app |
| Monitoring | Performance Insights (free tier), Enhanced Monitoring at 60 s |
| Upgrades | minor versions automatic in a Sunday maintenance window; major versions planned ahead, never allowed into paid Extended Support |

It is added to the CloudFormation stack (`deploy/aws/lms-ec2.yaml`): the DB subnet group, the instance, the parameter
group, the KMS key, the security group rule, and the alarms.

### 9.2 Database roles and secrets

| Role | Can | Used by |
|---|---|---|
| master | everything | nobody day to day; its password stays in Secrets Manager (`ManageMasterUserPassword`), readable only by a break-glass IAM role |
| `atlas_owner` | owns the schema, runs migrations | the app at start-up, migrations only |
| `atlas_app` | read and write the tables; only `INSERT` on `audit_log` | the app's requests |
| `atlas_read` | read-only on every table except `sessions` and secrets | reports and auditors (COA), when CBSUA asks |

- The app's database passwords are SSM SecureString parameters, read at start-up.
- The app's own sealing key (`server.key`) moves from `data/` to SSM too. It never enters the database or its
  snapshots (Guardian).

### 9.3 The `pg` driver

- **Pinned:** `pg` and its pure-JavaScript dependencies (`pg-pool`, `pg-protocol`, `pg-types`, `pg-connection-string`,
  `pgpass`, `postgres-*`, `split2`, `xtend`, `pg-int8`) at exact versions in `lms/package.json` and
  `lms/package-lock.json`.
- **Committed:** copied into `lms/vendor/node_modules/`, so the server never runs `npm install`, and its tests still run
  with no network.
- **Checked:**
  - a file `lms/vendor/MANIFEST` lists the SHA-256 of every file;
  - `test/vendor.test.js` fails if any file differs or an extra one appears;
  - `pg-native` and install scripts are never used.
- **Updated by hand:** a script refreshes the copy and the manifest, and the diff is reviewed like any code.
- **`CLAUDE.md` changes** from "No dependencies beyond Node's standard library" to "No dependencies beyond Node's
  standard library, except the committed `pg` driver (`lms/vendor/`)".
- **Amounts:** `numeric` values are read as strings, never floats (`pg-types` parser for OID 1700), so no centavo is
  lost.

### 9.4 Backups and the CBSUA account

Following the Operator's and Guardian's two-account design:

- **Accounts:** the workload account (LTDC) and a vault account held by CBSUA, with two named people and 2-step sign-in
  on its root login.
- **RDS:** automated backups give point-in-time restore for 35 days. AWS Backup copies a daily snapshot into a vault in
  the CBSUA account, under Vault Lock.
- **A daily logical copy** (`pg_dump`, encrypted) goes to an S3 bucket in the CBSUA account with Object Lock in
  compliance mode. It keeps the data readable with ordinary tools if RDS itself is ever the problem.
- **Uploaded files** (the encrypted stores on disk) sync hourly to the same bucket. The EBS snapshots stay as they are.
- **What the server may do:** upload to that bucket, and nothing else (no list, read or delete). Restores go through a
  break-glass role in the CBSUA account, and CloudTrail records every use.
- **Erasure:** the lock period is matched to the 35-day erasure clock, and the erasure ledger (`atlas.erasures`) is
  replayed after any restore. This is to confirm with CBSUA's DPO.

### 9.5 Deploys and monitoring

- **Releases:** started from the GitHub workflow after every suite has passed, replacing the 10-minute timer.
- **Start-up:**
  - run the migrations;
  - check `min_code_version`;
  - `/healthz` answers only when the database is reachable and the schema is current.
- **Rollback:** the previous code, never the previous data.
- **Node:** Node 22 is required. `deploy/aws/install-node.sh` must fail loudly instead of falling back to Ubuntu's Node 18.
  Plan Node 24 before Node 22's end of life (April 2027).
- **Alarms (CloudWatch):**
  - RDS CPU, free storage, connections, replica lag (none in single-AZ);
  - backup or copy failures;
  - app error rate;
  - write-lock waits over 2 s;
  - queries over 500 ms.
- **Connections:** the app keeps a pool of 10. The RDS db.t4g.small allows about 200.

### 9.6 Cost (Singapore, on-demand; estimates to check in the AWS Pricing Calculator)

| Item | Per month |
|---|---|
| App server (t3.small, as today) | about US$27 |
| RDS db.t4g.small single-AZ, 20 GB gp3 | about US$41 |
| KMS key, Secrets Manager, S3 copies, AWS Backup copies | about US$3–8 |
| **Total** | **about US$70–76** |

Upgrading to Multi-AZ later adds about US$40.

## 10. The move of the data (cut-over)

1. **The import tool** (`lms/scripts/pg-import.mjs`) reads a `db.json`, runs today's `normalize()` and every module's
   `restore*` validator on it (so only well-formed records go in), and loads every table with `COPY`, all in **one**
   transaction.
2. **Checks:**
   - per collection: the number of records, and a SHA-256 over the canonical JSON of all records (sorted by `id`),
     before and after;
   - the export tool (`lms/scripts/pg-export.mjs`) writes the database back to a `db.json`, which must be identical to
     the input.
3. **Rehearsals:** on the demo school, on a synthetic 20k-student school, and on CBSUA's data sample, each on a scratch
   RDS. Each rehearsal is timed; the real cut-over needs a window of under 30 minutes.
4. **Cut-over:**
   - announce it;
   - make ATLAS read-only;
   - take a final `db.json`;
   - import;
   - check counts and checksums;
   - switch the app to PostgreSQL;
   - smoke-test as each account type;
   - reopen.
5. **Fallback:** the final `db.json` is kept, read-only. A failure **during** the cut-over window falls back to it with
   no data lost (nothing was written). After reopening, the way back is point-in-time restore in PostgreSQL, never the
   old file.
6. **Restore drill:** restore the latest backup into a fresh RDS instance, export it, and compare. This is a gate before
   any CBSUA data goes in.

Admin **backup and restore** keep working:

- **Backup** streams the database out as today's JSON document.
- **Restore** validates the document with the same `restore*` functions, then empties and refills every table in one
  transaction, holding the write lock. A failure leaves the database as it was.

## 11. Phases

Weeks from a start on Monday 8 December 2026, for one developer.

| Phase | Weeks | What | Check before the next phase |
|---|---|---|---|
| **0. Design** | 1 (to 12 Dec) | this document, approved; the invariant register started | owner's approval |
| **1. The repository on today's data** | 2–6 | `server/store/` with the memory adapter; every module moved behind the repository, Finance first (its transaction replaces `finSnap`), the `Proxy` in `documents.js` early; the named queries and the slow-screen rewrites; `nextNumber`/`nextNo` behind `t.nextNumber`; the call-count, growth and direct-access tests | 0 direct `db.data` accesses outside `server/store/`; the growth test flat on 1k and 4k; all tests pass. **Released** (still on `db.json`) |
| **2. Privacy and safety** (alongside 1 and 3) | 2–8 | seal TIN, SSS, GSIS, PhilHealth, Pag-IBIG, bank and medical fields; the app key to SSM; audit never trimmed (`audit_log` table design); administrators without transactional powers; a second person to finalise payroll | Guardian's list done |
| **2a. Async on the memory adapter** | 7–8 | the repository and every handler become async; the memory adapter returns promises; prepare/apply split for slow work | all tests pass on the async memory adapter |
| **3. The PostgreSQL adapter** | 9–14 | `server/store/pg.js`; the schema, indexes and constraints; migrations and versions; the lock, timeouts and read transactions; sessions and audit tables; the vendored `pg`; the store contract, invariant and concurrency suites; the import and export tools | every suite passes on PostgreSQL in GitHub; the 20k-student test school under 200 ms per screen and 50 ms per save; query plans checked |
| **4. Infrastructure** (alongside 3) | 10–14 | RDS, KMS, roles, SSM, the CBSUA vault account, AWS Backup and S3 Object Lock copies, the release workflow, alarms, Node 22 required | a rehearsed rebuild from the backups |
| **5. Rehearsals and cut-over** | 15–16 | rehearsals on the demo school, the 20k-student school and CBSUA's sample; the restore drill; the cut-over of the demo/staging server | counts and checksums match; the round trip is identical |
| **6. QA and security check** | 16–17 | a full QA pass and a security assessment, every finding fixed; guides, What's new and the matrix updated | no open High finding |
| **7. Pilot** | from about April 2027 | CBSUA's data imported; a pilot of up to 3,000 students; daily checks for the first weeks | — |

**About 16–17 developer-weeks.** The compliance matrix's Missing items mostly wait until Phase 6 unless a second
developer takes them. Phase 1 is worth doing whatever happens: it fixes the Finance rollback bug and the slow screens on
today's storage.

## 12. Risks

| Risk | Severity | Mitigation |
|---|---|---|
| A check-then-write missed in the async move (duplicate numbers, overfull sections) | Critical | the global write lock (6.1); constraints (4.4); the concurrency harness; prepare/apply enforced in code (6.2) |
| A rollback that loses data | High | rollback restores code only; changes only add; `min_code_version` raised separately (7) |
| Slow screens once each pass becomes a query (10–100 s a page) | High | named queries; growth and call-count tests; query plans checked (5.2, 8.3) |
| The lock held by a stuck or crashed request stops all writes | High | timeouts (6.2); an alert at 2 s of waiting |
| Government IDs readable from a snapshot or a database password | High | sealed fields; the key in SSM, never in the database; limited roles; `pgaudit` (2, 9.2) |
| A compromised driver package | Medium | pinned, committed, hashed, reviewed; no install scripts (9.3) |
| The import loses or changes records | Medium | validators; counts and checksums; round trip identical; rehearsals (10) |
| Single-AZ: an Availability Zone failure | Medium | restore to another zone from point-in-time backups within 4 hours; Multi-AZ is a setting if CBSUA needs it |
| A cache serving stale or rolled-back data | Medium | only small, rarely changing tables; refreshed by `cache_version`; filled after commit (6.5) |
| The schedule slips past April | Medium | Phase 1 ships on its own; the pilot is gated on the checks, not the date |

## 13. Decisions and questions

**Decided by the owner (2026-12-05):**
- PostgreSQL;
- the `pg` driver (pinned and committed);
- RDS single-AZ.

**For the owner, with this design:**
1. Approve this design, and the change to the dependency rule in `CLAUDE.md` (9.3).
2. The pilot date: April–May 2027 as planned, or later.
3. Accept releases started from GitHub instead of the 10-minute auto-update (8.2, 9.5).

**For CBSUA (they do not block Phases 0–4):**
1. Sign the recovery targets: at most 5 minutes of data lost (now possible with RDS), back within 4 hours.
2. The DPO's answer on AWS Singapore, the retention schedule, and the erasure clock against locked backups.
3. Two named people to hold the vault account.
4. A sample of their data for the import rehearsal.
5. Whether CBSUA (or COA) will want the read-only role for their own reports.

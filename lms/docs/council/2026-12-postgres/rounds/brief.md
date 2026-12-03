# Brief: can all of ATLAS's data move into PostgreSQL?

**Asked by the owner (2026-12-03):** "Ask the council to check the current app build we have and if it is feasible to
integrate all the data into PostgreSQL." **Mode:** meeting (assessment and recommendation). **Nothing is built until the
owner approves.**

## The build today (read the code; paths are under `lms/`)

- **Runtime:** Node 22 (`node --version` v22.23.5 here; the AWS server installs Node from `deploy/aws/server-setup.sh`).
  **Rule in `CLAUDE.md`: no dependencies beyond Node's standard library** (Playwright only for screenshots and browser
  checks). `package.json` has no `dependencies`.
- **Store:** `server/db.js` `openDb()`: the whole database is one object loaded from `data/db.json` at start-up; every
  handler reads and changes the arrays in memory (`db.data.<collection>`, `data().<collection>`) **synchronously**, then
  calls `save()`, which writes the whole file (`JSON.stringify`, temp file, rename). About 147 top-level keys
  (collections plus settings objects) in `emptyData()`; ~30,000 lines of server code over 67 files read `db.data`
  directly (`grep -c "db.data\|data()\."`: admin 112, academic 94, api 91, hris 76, fees 74, classroom 54, finance 51 …).
  The header comment of `db.js` already says "moving to a real database later (e.g. Amazon RDS for PostgreSQL) is one
  table per collection".
- **Tests:** 673 tests (`npm test`, `node --test`), all on `memoryDb()` (synchronous, in memory) through
  `test/support.js` `setup()`.
- **Outside db.json:** uploaded files on disk (`data/files`, `data/documents`, `data/forms`, `data/applicant-files`,
  `data/chat-files`: encrypted per store); the audit log (`server/audit.js`); sign-in sessions in memory (`server/auth.js`
  `new Map()`, lost on restart); some fields sealed in the record with app keys (chat text AES-256-GCM, passwords,
  2-step secrets; `server/secrets.js`).
- **Transactions:** none across modules. Finance takes an in-memory snapshot of the `fin*` collections before a handler
  and restores it on failure (`server/api.js` `finSnap`), with a known bug where a late failure after an `await` throws
  away official receipts (council 2026-11-cbsua-modules, item 3). Backups and restores are whole-document
  (`/api/admin/restore`, the `restore*` functions per module).
- **Deploy:** one AWS EC2 server (Singapore), Caddy in front, `deploy/aws/update.sh` pulls the branch every 10 minutes and
  installs it only if its tests pass; daily snapshots and nightly copies (`docs/council/2026-11-aws-move/`).

## What earlier councils said (read them)

- `docs/council/2026-11-cbsua-modules/README.md`: at a 20k-student school `db.json` saves take ~485 ms (enrollments
  53 MB) and some screens take 17–31 s; past ~512 MB `JSON.stringify` fails and **every later write fails**. Benchmarks in
  `tuner-bench/`. Recommendation: **move storage to the built-in `node:sqlite`** (keeps the no-dependency rule; still
  marked experimental), one transaction across modules, a 20k-student CI test, before any CBSUA data.
- `docs/council/2026-11-cbsua-matrix-review/README.md`: the storage gate (node:sqlite, one transaction across modules)
  is one of the safeguards **the owner deferred on 2026-11-30** ("not yet, keep note of the safeguards later"); it stays
  a condition before any real CBSUA data.
- CBSUA: a state university with several campuses (Main, Sipocot and others), HRIS, FMIS, LMS and UIS data; a pilot of
  ≤ 2–3k students was discussed against a university-wide January start.

## The question for this meeting

1. Is it **feasible** to put all of ATLAS's data in PostgreSQL? What would have to change (the synchronous in-memory
   model, the tests, backups and restore, the sealed fields, the files, sessions, the no-dependency rule: a driver such
   as `pg`, or a hand-written client of the wire protocol), and how big is that job?
2. **PostgreSQL or the earlier `node:sqlite` recommendation** (or both: SQLite now, PostgreSQL later), for CBSUA's size
   and hosting (one EC2 server, or Amazon RDS)?
3. What must be true **before** any real CBSUA data goes in, and in what order?

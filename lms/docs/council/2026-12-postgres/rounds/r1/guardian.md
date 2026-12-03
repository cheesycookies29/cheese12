# Round 1 · Guardian (opening position)

**Recommendation.** For RA 10173 (the Data Privacy Act), neither engine solves anything on its own. The storage move
matters only because it forces four fixes that apply to either engine. If PostgreSQL is chosen, use RDS with a
customer-managed KMS key, and never put the app's key in the database.

**Why.**

- **Identifiers in clear.** Government IDs and bank details are stored as plain text: `tin`, `sssNo`, `gsisNo`,
  `philhealthNo`, `pagibigNo`, `bankAccount` (`server/hris.js:70,76`). Only passwords, 2-step secrets and chat are
  sealed (`server/auth.js:60-92`, `server/chat.js:194-204`). In PostgreSQL, everyone who can read the database can read
  them: every database role, `pg_dump`, and query logs that record parameters. Seal them before any migration,
  whichever engine.
- **The key lives with the data.** The EBS volume uses the AWS-managed default key (`deploy/aws/lms-ec2.yaml:119`), and
  `server.key` sits in the same data folder (`server/secrets.js:28-32`). Every snapshot holds both the ciphertext and its
  key. RDS fixes this only if the app key stays on EC2 (or in Secrets Manager or SSM) and never enters the database.
  `node:sqlite` on the same disk keeps the problem.
- **Who can read the data.**
  - SQLite: one file, one account (`server/db.js:301` mode 0640; `deploy/aws/update.sh:72`).
  - PostgreSQL adds a network listener, a master user, and RDS snapshots that can be shared to other AWS accounts.
  - PostgreSQL also adds something SQLite cannot: `pgaudit` can record who read payroll from outside the app, which is
    the kind of record COA expects when it asks who accessed the data.
- **Audit logs.** Their trimming is a code issue, not a storage one: Academic keeps 20,000 entries (`server/academic.js:63`,
  `server/fees.js:50`) and Finance 30,000 (`server/finance.js:102`). Fix it in the same migration
  (`docs/council/2026-11-cbsua-matrix-review/README.md:189`). The hash chain stores names and changed values in clear
  (`server/audit.js:129`); with tables, storing ids only, with the names in a side table, becomes cheap
  (`docs/council/2026-11-cbsua-modules/README.md:79-82`). An append-only table with UPDATE and DELETE revoked can sit
  beside the chain.
- **Erasure.** The `forget*` functions edit arrays in place (`server/notifications.js:107-113`, `server/hris.js:337-339`).
  In SQL they become cascades, and foreign keys must never cascade away records that COA, CSC or the National Archives
  require (payroll, service records, grades). PostgreSQL also keeps deleted rows until VACUUM, and in WAL and
  point-in-time backups. That fits the agreed 35-day limit only if the erasure ledger is replayed after every restore.
- **Where the data lives.** RDS in ap-southeast-1 is still Singapore, so the question for the DPO does not change
  (`docs/council/2026-11-cbsua-modules/README.md:124`). Today the 30 days of backups sit on the same disk
  (`deploy/aws/ltdc-lms-backup.cron:1-5`).

**Risks if ignored:**

- **High:** government IDs readable from a snapshot or a database password: a reportable breach under NPC Circular
  16-03.
- **High:** grade and payroll audit entries lost within a term: a COA finding.
- **Medium:** erased data coming back after a restore.

**Before any real data, on either engine:**

1. Seal the ID, bank and medical fields.
2. Move the app key off the server that holds the data.
3. Stop trimming the audit logs.
4. Get the retention matrix signed.
5. Get the DPO's answer on AWS Singapore.

**Verdict.** PostgreSQL is feasible and slightly better for compliance (separate keys, `pgaudit`, an append-only audit
table). It is not what blocks real data; the five items above are. Without them, RDS only puts unprotected government
IDs somewhere easier to reach.

**Question to the Operator.** Who would hold the RDS master password and the KMS key policy? Can snapshots and the
audit copy go to a separate, locked AWS account, so that no one person at LTDC or CBSUA can both read the data and
delete its backups or audit trail?

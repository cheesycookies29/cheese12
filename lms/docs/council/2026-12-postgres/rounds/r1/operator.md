# Round 1 · Operator (opening position)

**Recommendation.** Never run PostgreSQL on the same EC2 server. If ATLAS moves to PostgreSQL, use Amazon RDS. For
CBSUA now, `node:sqlite` on the current server is the least to run. Whichever store is chosen, the update and backup
path must be rebuilt first.

**Why.**

1. **The updater rolls data back with the code.** `update.sh` copies db.json before installing (`deploy/aws/update.sh:64`),
   and if the new version fails to start it copies that file back (`:90-92`), losing every write in between. With a real
   database:
   - migrations must only add, so the previous release still runs on the new schema;
   - rolling back the code must never restore data;
   - the copy taken before an update becomes a snapshot (`VACUUM INTO` for SQLite, an RDS snapshot).
2. **The tests on the server could not reach PostgreSQL.** They run as `nobody`, with an empty environment and no network
   (`update.sh:43-51`), so they cannot reach RDS. A local PostgreSQL would need a running service and credentials inside
   that sandbox. `node:sqlite` with `:memory:` fits the sandbox as it is. With PostgreSQL, the check that gates every
   update would test a different engine from production.
3. **Every backup is on the same disk.** The nightly copies go to `data/backups` (`deploy/aws/ltdc-lms-backup.cron:4-12`);
   apart from those there are only 7 daily EBS snapshots (`deploy/aws/lms-ec2.yaml:163-183`). Hourly off-site backups were
   already a condition of the AWS move (`docs/council/2026-11-aws-move/README.md:127`).
   - RDS's strongest point is point-in-time restore (to within about 5 minutes, kept 1–35 days) with nothing to operate.
   - The SQLite equivalent is WAL mode (which survives a crash-consistent EBS snapshot) plus an hourly `VACUUM INTO`
     copied to S3.
4. **One Node fallback would stop the server starting.** If NodeSource is unreachable, `deploy/aws/install-node.sh:23-24`
   quietly keeps Ubuntu's Node 18, which has no `node:sqlite`, so ATLAS would not start. That fallback must fail loudly.
   Node 22 reaches end of life in April 2027: plan Node 24.
5. **Memory is already tight.** The default is a t3.small with 2 GB (`lms-ec2.yaml:50-52`), and the whole data set sits
   in Node's memory. PostgreSQL on the same server would compete for it, which means moving up to a t3.medium.

**Rough monthly cost in Singapore, on-demand.** These figures are from memory; check them in the AWS Pricing Calculator.

| Option | Database | Total a month |
|---|---|---|
| Today (`deploy/aws/EC2.md:31-39`) | none | about US$27 |
| `node:sqlite` (S3 copies under US$1) | none | about US$27–28; about US$46 if moved to a t3.medium for 20k students |
| PostgreSQL on the same server | needs a t3.medium | about US$46, plus building and running WAL archiving yourself |
| RDS db.t4g.small, one zone, 20 GB gp3 | about US$41 | about US$68 |
| RDS, Multi-AZ | about US$80 | about US$110 |
| RDS db.t4g.medium | about US$75–150 | about US$100–180 |

RDS also needs a DB subnet group, a security group allowing port 5432 from `WebSecurityGroup` (`lms-ec2.yaml:78`), and
staying on a supported major version, or paying for Extended Support.

**Risks if ignored:**

- A failed update quietly erases a day's receipts.
- The check before each update tests a different engine from production.
- Losing the disk loses up to 24 hours of data, and possibly all of it, because every copy is on that disk.

**Needed from others:**

- **Architect:** migrations that only add; sign-in sessions moved into the database (today they are in memory,
  `server/auth.js`, so every automatic update signs everyone out).
- **Guardian:** a decision on the keys for the sealed fields. They must stay out of every database backup, as
  `password.key` does today (`EC2.md:223`).

**Verdict.** Move to `node:sqlite` on the existing server now, together with:

- a rebuilt update path: a snapshot before each update, and never restoring data on rollback;
- hourly off-site copies.

Move to RDS PostgreSQL only when CBSUA needs high availability, more than one server, or managed point-in-time restore,
at roughly US$40–80 a month more. Never self-host PostgreSQL on this server.

**Question to the Architect.** Can the storage layer promise that every schema change only adds, so the previous
release runs unchanged on the changed database? That is the only way `update.sh` can roll back the code without rolling
back the data.

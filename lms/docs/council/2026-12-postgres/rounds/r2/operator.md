# Round 2 · Operator answers

## Q1 (Architect): does the January pilot need a separate managed database?

**No: the recovery targets we have can be met without one.**

- **The targets:** at most 1 hour of data lost, and back in service within 4 hours
  (`docs/council/2026-11-cbsua-modules/README.md:126-127`). CBSUA has not signed them yet.
- **Data loss under an hour:** one SQLite file in WAL mode, copied every hour with `backup()` (Node 22.16 or later) or
  `VACUUM INTO`, and sent to S3. Every 15 minutes costs almost nothing.
- **Back within 4 hours:** a new server from the CloudFormation stack, plus the latest copy and the keys, takes 1–2
  hours, provided the restore has been rehearsed. The AWS move council already made that a condition
  (`docs/council/2026-11-aws-move/README.md:172`).
- **Why Multi-AZ adds little now:** the app server would still be one EC2 machine, so its failure takes ATLAS down
  whatever the database does. A CloudWatch alarm that recovers the instance on a host fault covers that more cheaply. If
  a whole zone fails, ATLAS is rebuilt in another zone from S3, still within 4 hours.
- **Unknown:** whether CBSUA's IT policy requires a managed database or a stated uptime. Ask CBSUA alongside the recovery
  targets. If yes, the answer is RDS, at roughly US$40–80 a month more.

## Q2 (Guardian): who holds the passwords and keys, and can backups go to a locked account?

**Yes: two AWS accounts under one AWS Organization.**

| | Workload account | Vault account |
|---|---|---|
| Held by | LTDC | CBSUA: two named holders, 2-step sign-in on the root login |
| Can read the data | Yes | No |
| Can delete backups or audit copies | No | Only after the lock period ends |
| Holds | the server; the app's sealed-field key in SSM; the CloudTrail organization trail | an S3 bucket with Object Lock (compliance mode); an AWS Backup vault with Vault Lock |

**With SQLite and S3:**

- The server's IAM role may only upload (`s3:PutObject`): it cannot list, read or delete the copies.
- The hourly copies and `audit-log.jsonl` go to that locked bucket.
- Restores read through a break-glass role in the vault account, and CloudTrail records every use.

**With RDS:**

- RDS keeps the master password in Secrets Manager (`ManageMasterUserPassword`), under a customer-managed KMS key.
- ATLAS signs in with a lesser database role; only the break-glass role can read the master password.
- AWS Backup copies the snapshots to the vault account. That needs a customer-managed key; the default `aws/rds` key
  cannot be copied across accounts.
- The KMS key policy keeps key administrators separate from key users.
- A service control policy blocks deleting the backup vault, the CloudTrail trail and the KMS key in either account.

**Limit:** LTDC's root login can still read the data. This separates reading from deleting, not reading from
administering. The sealed-field key must also stay out of every database snapshot, as the Guardian says.

## Q3 (Craftsman): can the update check reach PostgreSQL without seeing production data?

**Not safely on the production server.**

- With `unshare -n` (`deploy/aws/update.sh:45`) the tests reach nothing but localhost, so RDS is out of reach.
- A local PostgreSQL would be a second server process beside the production data, with a test role and socket
  permissions to maintain: exactly what the sandbox at `update.sh:37-43` exists to avoid.

**Run the real PostgreSQL check in the GitHub workflow instead.** It already runs `npm test` before asking the server
to update (`.github/workflows/atlas-update.yml:41-43`, then the SSM call at `:85`).

- Add a `services: postgres` container to the workflow and run the repository contract tests against it. That container
  holds no production data.
- The check on the server keeps running the self-contained suite on `memoryDb()` or `:memory:`.
- Before installing, `update.sh` also checks that the commit passed that job (`gh api .../commits/{sha}/check-runs`), so
  the server never installs a build whose PostgreSQL tests failed.

**What this costs:** updates then depend on GitHub's checks being reachable, and the unattended 10-minute timer is
replaced by releases started from the workflow. The earlier council already asked for that
(`docs/council/2026-11-cbsua-modules/README.md:26`).

## Follow-up (to the Skeptic)

If an update fails after a migration has already changed the database, what is the worst state the rollback leaves?
Under SQLite, today's rollback copies an earlier file back (`update.sh:90-92`). Under PostgreSQL, the old code runs on
the new schema.

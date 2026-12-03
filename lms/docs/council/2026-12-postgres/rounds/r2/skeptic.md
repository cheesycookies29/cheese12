# Round 2 · Skeptic's follow-up answer (to the Operator)

**The worst state after a failed update with a schema change.**

Today the rollback only runs if `/healthz` fails within about 20 seconds (`update.sh:71-77`). It then copies the file
taken before the update back (`update.sh:90-92`).

- **The real failure is a bug found an hour later.** Nothing rolls that back automatically, and copying the file back by
  hand throws away every write since the update. That includes OR and OP numbers already printed and handed out, which
  are then issued a second time. Duplicate receipts with no error are the worst outcome for COA; downtime is the lesser
  harm.
- **SQLite has the same flaw, plus one.** In WAL mode, copying the main file back while a newer `-wal`/`-shm` file sits
  beside it can mix two versions or corrupt the database. The copy must come from `backup()`, never a plain `cp`.
- **The migrations that run when the data is opened rewrite records in place** (`db.js:261-264`, for example
  `delete u.title`). Nothing reverses them, so a field deleted this way stays deleted under either engine.

**Under PostgreSQL with the Architect's add-only rule**, the old code keeps running and nothing is lost. The bad states
are quieter:

- **Drifting fields.** Rows the new code wrote carry new fields that the old code neither reads nor updates. When the
  update is installed again, the new code trusts those stale values.
- **A half-applied change.** `CREATE INDEX CONCURRENTLY` cannot run inside a transaction, so a failure leaves an
  invalid index. A new unique index can also fail on duplicates that already exist.
- **The worst case: no version can start.** If a release breaks the rule, or raises `min_code_version`, the rollback
  refuses to start. The only way back is a point-in-time restore, which loses writes back to the recovery target.

**What I need:**

- every migration in its own transaction, or written so it can be re-run safely;
- a test that fails the build when a migration drops or renames anything;
- `min_code_version` raised only by a release separate from the one that needs it;
- a routine rollback that never restores data.

**Does the Architect's answer to my question satisfy me? Mostly.** A global `pg_advisory_xact_lock`, constraints and
the harness do make requests isolated by construction. But "slow work before the lock" is exactly how `finSnap` broke:
hash the password, then write using data read before the wait. Any check made before the lock must be repeated inside
it, and that needs a code rule or a test, not just a convention.

**Still open:**

- **A stuck lock.** A request that hangs or crashes while holding the lock stops every write. It needs `lock_timeout`,
  `statement_timeout` and `idle_in_transaction_session_timeout`, plus an alert when waits run long.
- **The in-memory copies.** The small collections the Architect keeps in memory must not keep changes from a
  rolled-back transaction, and they will go stale once there is more than one app server.

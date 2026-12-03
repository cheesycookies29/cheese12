# Round 3 · Operator

- **Key insight:** the engine matters less than how releases and rollbacks work. Today's rollback
  (`deploy/aws/update.sh:90-92`) can reissue receipt numbers and corrupt a WAL file under either engine. The fix is the
  same for both: schema changes that only add, rollbacks that restore code but never data, and copies made with
  `backup()`.
- **Unresolved tension:** whether CBSUA's IT policy or uptime needs force RDS anyway (about US$40–80 a month more, and the
  real database checks moved off the server); and whether the owner accepts giving up the 10-minute auto-update for
  releases started from GitHub.
- **Recommendation to the owner:** for the pilot, `node:sqlite` on the existing EC2 server, with the repository layer,
  hourly locked copies in a separate AWS account held by CBSUA, and one rehearsed restore. Keep RDS PostgreSQL as a costed
  later step, started only for a named need.
- **Question for the owner:** will CBSUA sign a recovery target (at most 1 hour of data lost, back within 4 hours), and
  does its IT policy require a managed database?

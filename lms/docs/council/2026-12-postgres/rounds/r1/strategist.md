# Round 1 · Strategist (opening position)

**Recommendation.** Ship the `node:sqlite` store in December as planned, with a schema that can move to PostgreSQL later.
Do not make PostgreSQL the main database before CBSUA goes live. If CBSUA has a real reporting or IT need, add a
one-way PostgreSQL reporting copy after the January go/no-go.

**Why.** Nothing in CBSUA's requests or the compliance matrix asks for PostgreSQL: a search of
`docs/council/2026-11-cbsua-requests/` finds no mention of PostgreSQL, MySQL or RDS. Until the owner confirms the reason,
the likely ones are guesses:

- CBSUA's IT office wants a database it recognises;
- the terms of reference name an "RDBMS";
- Power BI or Metabase reports;
- COA auditors running their own queries;
- hiring, or a second developer;
- RDS managed backups.

Almost all of these are about reading the data, not about how ATLAS writes it. A reporting copy covers them in about
1–2 weeks of work.

Making PostgreSQL the main database is a much bigger job:

- every query waits on the network, so the ~30k lines in 67 files that read `db.data` become `async`;
- the 673 synchronous tests need reworking;
- it needs a driver (breaking the no-dependency rule) or a hand-written client for PostgreSQL's network protocol;
- backup, restore, the sealed fields and sessions all need redoing.

That is about **10–14 developer-weeks**. It moves the start from January to about March or April, and stalls the 47
Missing and 120 Partly matrix items. `node:sqlite` is built into Node and synchronous, so handlers keep their shape; the
earlier council sized it at about 3 weeks.

**Minimum before real CBSUA data goes in (either database):**

- data off `db.json`, with one transaction across modules;
- the Finance rollback (`finSnap`) bug fixed;
- the 20k-student test passing in `npm test`;
- sign-in sessions that survive a restart;
- hourly off-site backups, with one restore rehearsed;
- auto-update off, deploying from a release branch;
- the DPO's sign-off.

The engine is secondary; getting off the JSON file is the gate.

**Sequence:**

1. **December:** the SQLite store behind one adapter, in PostgreSQL-portable form (amounts in whole centavos, ISO dates,
   no SQLite-only features). Fix the rollback bug. Add the 20k-student test.
2. **2027-01-08:** go/no-go, with a pilot of at most 3k students.
3. **Q1:** the matrix items for the January modules.
4. **Q2, only if a named need exists:** the PostgreSQL reporting copy.
5. **Only if a second app server, a contract clause or high availability requires it:** PostgreSQL as the main
   database.

**Risks if ignored:**

- PostgreSQL first: the pilot slips and the Missing items pile up.
- No portability now: a later move costs twice.
- Skipping the gate: data loss once the file reaches about 512 MB.

**Verdict.** PostgreSQL is feasible but the wrong first step. Build SQLite with PostgreSQL-ready columns now, and add
PostgreSQL later as a reporting copy only when a named CBSUA need appears.

**Question to the Architect.** If the SQLite adapter is built with PostgreSQL-ready columns, how much of a later
PostgreSQL move is already paid for? In weeks, how does SQLite now plus PostgreSQL later compare with PostgreSQL now?

**Question for the owner.** Is PostgreSQL a written CBSUA requirement (terms of reference, contract, or their IT office),
or your own preference? Would a read-only PostgreSQL copy for reports satisfy whoever is asking?

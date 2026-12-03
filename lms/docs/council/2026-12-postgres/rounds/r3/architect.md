# Round 3 · Architect

- **Key insight:** the engine matters less than the structure around it. With a repository interface, the add-only
  schema rule, and one transaction per request (any check made before a pause repeated inside it), either engine is
  safe. Without them, PostgreSQL turns the `finSnap` bug into a risk on every route. The Tuner's growth test (call counts
  compared on a 1k and a 4k test school) makes this enforceable.
- **Unresolved tension:** small collections in memory against correctness: rollback, staleness with more than one
  server, and the size cap for "small" are still open (the Skeptic, the Tuner).
- **Recommendation to the owner:** build `node:sqlite` behind a narrow, PostgreSQL-ready repository layer now (about 6–8
  developer-weeks), and pass the storage, rollback and privacy gates before real CBSUA data goes in. Move to RDS
  PostgreSQL later (about 6–9 more weeks) only for a named need.
- **Question for the owner:** is PostgreSQL a written CBSUA requirement (terms of reference, contract or IT policy), or
  your preference? Would a read-only PostgreSQL copy for reports satisfy it?

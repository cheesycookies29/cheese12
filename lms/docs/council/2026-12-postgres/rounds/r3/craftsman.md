# Round 3 · Craftsman

- **Key insight:** the Operator's split solves the test problem. The server keeps running the self-contained suite on
  `:memory:`, and the real PostgreSQL contract tests run in GitHub with a service container. The repository layer becomes
  the place where storage is tested: the Architect's narrow interface (no `find(predicate)`) and the Tuner's call-count
  check catch query-per-row loops on any engine.
- **Unresolved tension:** in async handlers, "slow work before the lock, checks repeated inside it" still has no test
  that enforces it (the Skeptic's point). And `node:sqlite` needs Node 22.5 or later, while
  `test/node-compat.test.js:1-5` says some servers still run Node 18.
- **Recommendation to the owner:** approve `node:sqlite` behind a narrow repository, moved over one collection at a
  time, with a test that only lets direct `db.data` accesses go down and contract tests run against both backends. Spend
  on PostgreSQL only when a named requirement appears.
- **Question for the owner:** will you move every ATLAS server to Node 22.5 or later before the storage change, or
  retire the ones still on Node 18?

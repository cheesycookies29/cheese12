# Round 3 · Skeptic

- **Key insight:** the risk was never PostgreSQL itself. It was the switch to async code and a rollback that restores
  data. The Architect's global lock and the add-only schema rule handle both, which makes the order (SQLite first,
  PostgreSQL later) safe as well as cheaper, with about 60–70% of the cost shared.
- **Unresolved tension:** everyone agrees that releases should be started from the workflow and that a rollback must
  never restore data. Nobody owns turning off the 10-minute auto-deploy before CBSUA data arrives. Until then,
  `update.sh:90-92` can still quietly reissue OR numbers.
- **Recommendation to the owner:** approve SQLite now, with:
  - one transaction per request;
  - unique constraints on every number series;
  - the concurrency and call-count tests;
  - rollbacks that restore code only.

  Treat PostgreSQL or RDS as a later step, only for a named need, and add no driver until then.
- **Question for the owner:** will CBSUA require a managed database or a contractual uptime? If so, RDS moves onto the
  pilot's critical path.

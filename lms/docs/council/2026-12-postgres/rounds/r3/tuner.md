# Round 3 · Tuner

- **Key insight:** the engine is not what makes ATLAS slow; the quadratic loops in the handlers are (`atCampus`: 92k
  passes at 16k students). PostgreSQL, SQLite and a write-through copy all keep them until the screens are rewritten,
  and a test that fails when calls grow with data size keeps them from coming back.
- **Unresolved tension:** small collections kept in memory (the Architect, for speed) against stale copies and changes
  kept from rolled-back transactions (the Skeptic). Nobody has set a size cap, or said how those copies stay correct with
  more than one app server.
- **Recommendation to the owner:** approve `node:sqlite` behind the repository layer now, with the slow-screen rewrites
  and the call-count test (about 6–8 developer-weeks). Move to PostgreSQL only when a second app server or a managed
  database is actually needed.
- **Question for the owner:** will CBSUA's IT policy or contract require a managed database (RDS) or a stated uptime?

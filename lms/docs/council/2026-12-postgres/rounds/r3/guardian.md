# Round 3 · Guardian

- **Key insight:** PostgreSQL or SQLite barely changes compliance. What does change it is the Operator's two-account
  split (`r2/operator.md` Q2), which works on either engine: LTDC's account can read the data but cannot delete backups
  or audit copies, and CBSUA's locked account can do the reverse. The Skeptic also showed that a manual rollback reissues
  OR numbers (`r2/skeptic.md`), which COA treats as worse than downtime.
- **Unresolved tension:** LTDC's root login can still read everything, so reading is not separated from administering.
  And compliance-mode Object Lock blocks erasure until the lock ends; nobody has yet matched the lock period to the
  35-day limit and the erasure ledger.
- **Recommendation to the owner:** build on SQLite now, with government IDs sealed, the app key in SSM, audit logs never
  trimmed, and the CBSUA vault account set up. Move to PostgreSQL only for a named need.
- **Question for the owner:** will CBSUA, through its DPO, accept AWS Singapore and hold the locked vault account with
  two named people, or does it require the data on its own premises?

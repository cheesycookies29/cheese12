# Dossier QA: permissions and security (tester 2)

2 December 2026. Branch `draft/dossier`, own server on port 45402 with demo data plus a large test set (3,000 people, 30,000 tickets, 50,000 tasks). Nothing in the worktree or main checkout changed. Evidence in `evidence/`, scripts in `scripts/`. (Saved by the lead from the tester's hand-back; the tester's tool could not write this file.)

**Counts:** Critical 0, High 0, Medium 3, Low 4, Info 4.

| ID | Sev | Where | Role | Steps | Expected | Actual | Evidence |
|---|---|---|---|---|---|---|---|
| P-1 | Medium | Queue Approve with Undo (`pending.js`), `POST /api/approvals/:id/approve` | Approver | Mark files 1 day remote work; Juan clicks Approve and goes offline before 6 s ends (kept in localStorage); Mark edits the request to 10 days; Juan comes back online | Approval covers only the version seen | Level 1 recorded as approved by Juan for the 10-day version; also on his next sign-in, however much later. No version check | evidence/b-stale-approval.txt (A) |
| P-2 | Medium | `GET /api/dossier/prefs`, `/circle`, `/person/:id` | Any account | Large data, rate limits on; pin 12 people, read prefs repeatedly | A self-service account cannot slow the server | Prefs read rebuilds the index per pin, blocking 0.55–0.8 s; circle 0.6–0.9 s; no 429s; other users waited median 1.7 s, max 7.1 s | evidence/t-ratelimit.txt, t-perf-full.txt |
| P-3 | Medium | `PUT /api/dossier/prefs` | Any account | 105 MB database; repeat an unchanged PUT | Cheap | Every PUT rewrites the whole database synchronously (2.3–4.1 s); 30 parallel PUTs held another request 17 s | evidence/t-perf-full.txt |
| P-4 | Low | Approve with Undo, then close the tab | Approver | Approve, close tab after 1 s | Cancel, or say it will send | Sent at once; the request label stays in localStorage on a shared PC until that account signs in there again | evidence/b-stale-approval.txt (B) |
| P-5 | Low | `/api/dossier/person/u-<account>`, project team links, locked-section notes | Without `employees.view` | Compare `/api/people/<id>` with the dossier | Nothing beyond module routes | Adds `employeeId` and links HR-linked members by employee id; "There is no HR record for this account" reveals which accounts have one | evidence/t-empid.txt, diff-output.txt |
| P-6 | Low | Audit log | HR, payroll, PM | Open home, then dossiers | Log matches what was viewed | Logged as "List with pay"/"Record with pay" though no pay is shown; each home visit logs an employee-list view | evidence/audit-with-pay.txt, t-audit.txt |
| P-7 | Low | Side column queue badge | Two accounts, one tab | employee.demo (5) signs out, lea.qa signs in without reload | Own count | Shows 5 (real 0) for up to 30 s | evidence/b-switch-user.txt |
| P-8 | Info | Decision key on approve/reject/return | Approver | Approve with key K, then reject with K | Key belongs to one decision | 200 "repeated", reject silently does nothing; repeat check runs before approver check | evidence/t-approvals.txt |
| P-9 | Info | Project dossier, Service Desk off | it.demo | Turn off Service Desk | Tickets locked as "turned off" | Empty open section; no leak | evidence/t-modules.txt |
| P-10 | Info | Circle, Since yesterday | Asset viewers | Code reading | Join by id | Equipment history matched by display name; same-named accounts see each other's lines (both already need `assets.view`) | server/dossier.js 619–640 |
| P-11 | Info | Public share link and support form | Public | Read both with Dossier on | Only `look` added | Only `look` added (validated), also before a link's password | evidence/t-public.txt |

## Verified as safe
- 14 accounts × 104 dossier reads diffed against module routes: nothing extra except P-5. Event staff 403 everywhere.
- No pay key or value for any role. Locked sections carry only `source`, `locked`, `keeper`. "Not found" and "not yours" both 404.
- Modules off and grants removed lock or 404 correctly. Must-change-password 403, disabled session 401, 2-step not set up 403, bogus cookies 401.
- Traversal, `__proto__`, query smuggling, unicode and long keys: 404, no 500s, no prototype pollution.
- Prefs: unopenable pins never shown or named; malicious/over-limit pins cleaned; cross-site and text/plain refused.
- XSS payloads in ~10 kinds of names across all Dossier views for 6 roles: nothing executed.
- Decision key: replays, other account's key, 20 parallel sends, invalid keys, wrong level, cross-site: correct; keys never returned.
- Look setting: admins only; only classic/dossier accepted.

## Suggested fixes
P-1 send the request version with the key and refuse on change; expire kept approvals. P-2 build the index once per request; count a dossier read as several rate-limit hits. P-3 skip the save when prefs are unchanged. P-5 omit `employeeId` without `employees.view`. P-7 reset the queue count on sign-out.

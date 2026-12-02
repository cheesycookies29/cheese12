# Dossier QA: functional (tester 1)

2 December 2026. Branch `draft/dossier`, own server on port 45401 with demo data (plus test accounts support.demo, sales.rep, longname.demo). Nothing in the worktree changed. Screenshots in `shots/` (74), scripts in `scripts/` (t1–t27, lib.cjs). (Saved by the lead from the tester's hand-back; the tester's tool could not write this file.)

**Counts:** Blocker 0, High 3, Medium 8, Low 10.

| ID | Sev | Where | Steps | Expected | Actual | Screenshot |
|---|---|---|---|---|---|---|
| F-1 | High | Queue Approve with Undo, two tabs | Approve in tab A; within 6 s Undo in tab B | Cancelled | Tab A's timer still sends; level 1 approved (A's entry never adopted, `send()` doesn't check the note) | undo-H4-second-tab-undone.png |
| F-2 | High | Queue Approve with Undo, offline | Approve, go offline; send fails, row still shows Undo; click Undo, go online | Undo cancels; friendly toast | Undo does nothing; approval sent when online; toast "Failed to fetch" | undo-H3-offline-undo-click.png, undo-S8-offline.png |
| F-3 | High | Pins across browsers | A has [Maria]; B pins Juan, Andrea; A (not reloaded) pins Mark | 4 pins kept | [Maria, Mark]: `togglePin` sends A's stale list and the server replaces it; unpin too | pins-stale-browser-overwrites.png |
| F-4 | Medium | Queue one-click Approve | 19 days Vacation Leave with 15 credits | Leave Without Pay warning as in the Approval Center | Plain one-click Approve (the dossier dialog does warn) | lwop-queue-row.png, lwop-dossier-dialog.png |
| F-5 | Medium | Project dossier counts | Open DEMO-PRJ-0001 | Matches Projects (17) | Lens 19: `category !== 'done'` counts cancelled tasks and subtasks (also PRJ-0005, 0013, cancelled 0009); person dossier task list same filter | project-DEMO-PRJ-0001-*.png |
| F-6 | Medium | Event staff under Dossier | event.demo with Dossier on | Refused gracefully, Classic and own module | Dossier side column and "Something went wrong… Is the server still running?" (server 403 correct) | event-dossier-landing.png |
| F-7 | Medium | Equipment dossier "Held by" | IT/Support click holder Ramon (no account) | No link or "kept by HR" | "You cannot open this person's dossier…" | it-holder-link-dead.png |
| F-8 | Medium | Person dossier Tickets | Admin/IT open Mark's or Kristine's dossier | HD-000002, HD-000001 | "No Service Desk tickets": join on `requester.userId` only, null for tickets filed before the account existed | F-tickets-*.png |
| F-9 | Medium | Pin cap 12 | Pin a 13th | Notice that the oldest made room | Oldest dropped silently; toast condition never true | pins-13th-no-notice.png |
| F-10 | Medium | Circle "Open elsewhere" | Juan's row for Mark; Juan can't see IT Assets or Service Desk | "Not shown to you" | "Nothing open" though Mark holds 2 items and has a ticket | circle-employee.demo.png |
| F-11 | Medium | Person dossier as supervisor | Juan opens Mark's dossier | "Reports to you." | "Reports to Juan Dela Cruz." | decide-mark-dossier.png |
| F-12 | Low | Time and leave | Mark's dossier | All requests or "more" | Count 16, 6 rows, no "more" | decide-mark-dossier.png |
| F-13 | Low | Needs you order | Mark's dossier | Soonest first like the Queue | Newest filed first | decide-mark-dossier.png |
| F-14 | Low | Own dossier of account-only user | longname.demo | No dead self-service links | File a request, attendance, payslips, HR record bounce to home | longname-own-dossier.png |
| F-15 | Low | Search and People | Account-only person; People as IT | Found | Not found; IT's People empty | F-search-accountonly-none.png, it-people-directory.png |
| F-16 | Low | Search freshness | New CRM account, search at once | Found | Not for up to 60 s (cached pool) | search-results.png |
| F-17 | Low | Side column Queue count | Decide from a dossier | Updates | Stale up to 30 s (known limit) | t7 output |
| F-18 | Low | Collapse/Expand all | Collapse all, click a lens, click button | Expands | Reads "Expand all" but collapses | t22 output |
| F-19 | Low | Since yesterday | Juan's home | Notifications join people's groups | Sit under "CORE", repeat lines | circle-employee.demo.png |
| F-20 | Low | `#/d/equipment` typed by sales/payroll | Open it | "Not available to you." | "Something went wrong. Your account is not linked to an employee record" | F-equipment-dir-no-employee.png |
| F-21 | Low | Dates in person.js/client.js (code) | — | Manila "today" | UTC date via toISOString; wrong 00:00–08:00 Manila | n/a |

## Checked, not counted
- One Approve by HR approves both levels when the same person is supervisor and HR (the Approval Center does the same).
- Demo clock-ins are Manila time on a UTC server, so a clock-out can precede a clock-in in demo data.

## Verified working
Shell per role (Directory, Pinned, Registers; every register sub-menu matches Classic and renders); look switch on/off and preview exits; Classic loads no Dossier code, icons or fonts. Undo in the same tab, letting it send, navigating, sign-out, tab close (resend with same key), reload, offline then online: no lost or doubled approvals; level 2 reaches HR. Approve, Return with remarks (required) and Reject in dossiers. Data matches modules across all 30 client dossiers, person equipment and requests, all 16 equipment dossiers and sites; new/edited/deleted records appear at once. Home clock in/out, Open your dossier. Lenses, locked sections, cross-links (9 roles × 30 pages crawled; dead ends only F-7, F-20). Pins, cap, cross-browser, migration; home choice per account. Search via Ctrl K and /. Employee without account has a full dossier for HR/admin; long names wrap; a slow load can't overwrite a newer page.

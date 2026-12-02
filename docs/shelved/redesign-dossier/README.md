# Shelved: the "Dossier" redesign (2 December 2026)

Parked for later. Nothing here is loaded by CORE: the app still uses `public/css/styles.css` and the current
screens as they are. Everything below was built and tested on separate local copies and never deployed.

## What it is
A new UI/UX for CORE where you find things by **people, clients, projects, sites and equipment** instead of by
module. The side column is a Directory (Your circle, Queue, People, Clients and agencies, Projects, Sites,
Equipment), then Pinned items, then **Registers** (today's module pages, unchanged and one click away). Each
person, client, project, piece of equipment and site has a **dossier**: one page gathering every module's records
about it, with a gold highlighter on what needs you and decisions (approve, return, reject) made in context.
Home is **your circle**: the people you look after and the one thing each has waiting on you. Type is Figtree and
Literata (open stand-ins measured against Anthropic's typefaces, which are proprietary); icons are Phosphor
duotone (MIT). It is a switchable **Look** (Admin panel → Settings & branding): Classic stays the default and is
unchanged when Dossier is off.

It merges two of ten drafted templates (Fable 5.2's and Opus 5.5's "Dossier"), chosen by the user.

## Status when parked
- **Draft finished** (5 commits on `draft/dossier`): server reads per dossier through each module's own
  permission checks, per-account pins, project/equipment/site dossiers, safe Undo on approvals, guides and a
  what's-new line (0.78.0). `npm test` 975/975, journeys 33/33 in both looks, accessibility checks passed.
- **QA run** by three testers: 0 blockers or critical; High 5 (one, Chat on phones, also affects Classic),
  Medium 16, Low 21, Info 4. Permissions held: no account saw more than it can in the module pages (one Low
  item, P-5). Reports in `qa/`.
- **Fixes started, then stopped by the user** part-way: two branches, `draft/dossier-fix-logic` and
  `draft/dossier-fix-ui`, each ending in a "work in progress" commit that is **unreviewed and untested**.

## What's in this folder
| Path | What |
|---|---|
| `git/redesign-dossier.bundle` | The exact git history: `draft/dossier` (finished draft, base 08a41bf), `draft/dossier-fix-logic` and `draft/dossier-fix-ui` (partial fixes on top of it) |
| `NOTES.md` | The draft's notes: what was built, files, icon choice, permissions approach, checks |
| `qa/functional.md`, `qa/permissions.md`, `qa/devices-a11y.md` | The three QA reports (findings F-, P-, D- with steps) |
| `compare/` | Before (Classic) and after (Dossier) of 15 screens, desktop light |
| `templates/` | All ten drafted directions (static pages + `DESIGN.md` each): Fable t1 Workbench, t2 Binder, t3 Daybook, t4 Relay, t5 Dossier; Opus t1 Switchboard, t2 Plaza, t3 Folio, t4 Dossier, t5 Routing |
| `type/` | The measurements of Anthropic's type and how the open faces were ranked (numbers only) |
| `icons/` | The two Phosphor duotone icon analyses and name mappings (the draft uses Fable's) |

The private review pages published during the work (template gallery, before/after comparison) stay in the
owner's Claude artifacts; this folder holds their content.

## To pick it up again
1. Restore the branches: `git fetch docs/shelved/redesign-dossier/git/redesign-dossier.bundle 'refs/heads/*:refs/heads/*'`
   (creates `draft/dossier`, `draft/dossier-fix-logic`, `draft/dossier-fix-ui`).
2. Start from `draft/dossier`, merge the latest code into it, then either finish the partial fixes (review the two
   WIP commits first; they were stopped mid-work) or redo the fixes from the QA reports.
3. Fix every finding in `qa/`, re-test with the same three passes, bump the version, retake guide screenshots,
   and release with Classic as the default.

## The QA findings to fix (summary; details in `qa/`)
- **Approve with Undo:** Undo in a second tab or after a dropped connection doesn't stop the send (F-1, F-2);
  bind decisions to the request version seen (P-1); the queue's one-click Approve skips the Leave Without Pay
  warning (F-4); tab-close rule and decision keys (P-4, P-8).
- **Pins:** a stale browser overwrites pins added elsewhere (F-3); no notice when the oldest pin is dropped (F-9);
  every save rewrites the database (P-3).
- **Phones and keyboard:** Help unreachable on phones under Dossier (D-1); smaller touch targets than Classic
  (D-2); sticky bars at high zoom (D-3); focus lost after actions, no page titles (D-4); no skip link (D-5); the
  tablet icon rail (D-6); and Lows D-7 to D-13.
- **Numbers and wording:** cancelled tasks counted (F-5), missing tickets (F-8), "Nothing open" vs "Not shown to
  you" (F-10), "Reports to you" (F-11), and Lows F-12 to F-21.
- **Dead ends:** event staff error page under Dossier (F-6), dead holder links (F-7), F-14, F-20.
- **Speed with a large company:** index rebuilds let one account slow others (P-2).
- **Chat on phones (also in Classic, D-14):** the New chat button is off-screen. The fix is in the UI fix branch.

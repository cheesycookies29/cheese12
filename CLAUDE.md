# Working in this repository

Two apps live here: the Lancaster ERP (repo root) and **Lancaster ATLAS** (`lms/`), the school
platform (ATLAS home, Learn, Admin panel, Academic, People, Finance).

## ATLAS: keep the user guides current with every change

ATLAS has in-app **Help & guides** (`/help/`), written in `lms/docs/guides/` (one Markdown file per
kind of user; format and process in `lms/docs/guides/README.md`). They ship with the code, so they
must change in the same commit as the feature:

1. A change a user can see (new screen, button, rule, renamed label) → update the guide(s) for the
   roles who use it, and add a line to `lms/docs/guides/whats-new.md` (newest first).
2. A screen that looks different → retake its screenshots: `cd lms && npm run guides:screenshots -- <file.jpg>`
   (all: `npm run guides:screenshots`). New images go in `docs/guides/screenshots.json`.
3. `cd lms && npm test` must pass: `test/guides.test.js` fails when a sidebar item has no guide, an
   image is missing, or a guide's header or sections are wrong.

Administrators can edit guides in ATLAS; their version is kept and they are told when the built-in
guide changes, so improve the built-in guides freely.

## Bug hunt before every push

Every push to the working branch deploys to production (ltdc-core.com), so each change is hunted
for bugs before it is pushed:

1. When the change is written and its tests pass, run the built-in **`/code-review high`** on the
   diff that will be pushed (the unpushed commits and working tree; for a large release, the range
   since the last deploy). Use `max` only when the user asks for it.
2. Check each finding on the cited lines before acting on it. Fix the real ones in the same change,
   with a test that fails without the fix; leave the rest with the reason they are not bugs.
3. Rerun the affected tests (`npm test`, `cd lms && npm test`, the relevant journeys), then push.
4. In the report to the user, say what the hunt found and fixed (or that it found nothing). Fixes a
   user can notice also go in the devlog entry as `fixed`.

## Other conventions

- Develop on the branch you are given; end commit messages with the attribution lines given in the session.
- `cd lms && npm test` before committing. No dependencies beyond Node's standard library (Playwright only for the screenshot script and browser checks).

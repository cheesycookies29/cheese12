# Shelved: the "Ledger" redesign (1 December 2026)

Kept for later. Nothing here is loaded by CORE: the app still uses `public/css/styles.css` as it is.

## What it is
A redesign to make CORE look less AI-made. Two models each wrote an independent draft as one stylesheet
layered on top of `styles.css`, using the Taste Engine's AI-pattern audit (its reference search was
unavailable: the account had no credits, so references were chosen by hand and measured in a browser).

- `draft-fable/` (Fable 5.2, **the one chosen**): "a well-kept ledger". A slim maroon ribbon instead of the
  gradient hero, square ruled tiles with no coloured stripes or shadows, IBM Plex Sans and Plex Mono, gold
  only for "needs attention", neutral grey dark mode. References: IBM Carbon (main), GOV.UK Design System.
  `NOTES.md` has the AI-pattern audit, every decision and its source, contrast checks and the follow-ups that
  need markup changes; `BRAND.json` is the design system with citations; `draft.css` is the stylesheet
  (`draft.src.css` its readable source).
- `draft-opus/` (Opus 5.5): "a well-kept company register", the alternative (GOV.UK, Stripe docs, Are.na).
- `compare/`: before / Fable / Opus screenshots of eight screens (home, home on a phone, home dark, the
  employee list, a dialog, Event control, Chat, the Admin panel), rendered with the demo data.
- `ledger-skin-partial.patch`: the start of applying the Fable draft as a second, switchable skin (the
  previous design kept as the **Classic** skin, selectable under Admin panel → Settings & branding → Look).
  Stopped part-way and **never reviewed or tested**: a new `public/css/skin-ledger.css`, the self-hosted IBM
  Plex Sans fonts with their licence, the start of the Look setting (shared/brand.js, server/branding.js,
  server/config.js, the Settings center, the settings page), the pages that load styles.css, and a test.

## To pick it up again
1. Apply the partial work on a fresh branch from the current code: `git apply --3way docs/shelved/redesign-ledger/ledger-skin-partial.patch`
   (files that changed since 1 December may need their conflicts resolved).
2. Finish the plan: `styles.css` unchanged as Classic; the Ledger skin in its own stylesheet, active only when
   chosen; a company-wide Look setting (Ledger | Classic) applied early with no flash, on every page that loads
   styles.css; the ribbon readable with any brand colour and logo; every screen covered (Sales & CRM, Service
   Desk, Payroll, Documents, PDF Studio, sign-in and the others the draft did not render).
3. `npm test`, the full journeys run (under both skins at phone width), every guide screenshot retaken, a
   what's-new line and the admin guide section "Change CORE's look".

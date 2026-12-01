# CORE re-skin, draft 1 ("the ledger")

Status: a draft for review. Nothing in `/home/user/cheese12` was changed, committed or pushed. The
draft is one override stylesheet (`draft.css`) injected on top of `public/css/styles.css` in a
throw-away CORE server with the demo data. No markup or JavaScript changes.

## What did not go to plan (read first)

- **Taste Engine search and extraction could not run.** The account has 0 credits
  (`search_brands` answered "insufficient credits"; `list_brand_extractions` is empty). So there are
  no ranked search results, no engine extractions, and the skill's "rank decides authority" rule
  could not be applied. Only `lookup_slop` (free) and the skill texts were used from the engine.
- **Substitute:** two public design systems were chosen by hand and measured directly with
  Playwright (screenshots in `study/`, computed values in `study/measured.json`). The choice of
  references is therefore my judgment, not the engine's ranking. With credits, the three searches in
  the brief should be re-run and the direction checked against what they return.
- A third, cross-industry reference was attempted twice and failed: ft.com answered with a
  Cloudflare check (403) and sbb.ch rendered empty. Nothing from either is used.
- `lookup_slop` returns the nearest rubric dimensions, not a pass/fail verdict. "Verdict" below
  means the dimension it matched and my reading of CORE against its slop/good/great text.
- Carbon's dark-theme values and its type-scale names come from Carbon's published tokens, not from
  this run's measurements (only the light components were measured).
- The skill's ship gate asks for a comparison image per adopted device; five were made
  (`study/pairs/`), not one for every component.

## Direction

It should feel like a well-kept ledger: square, ruled, quiet, with the brand in one confident place.
CORE today is white rounded cards on a blue-grey canvas with tinted icon squares, pills, stripes and
a gradient banner, which is the default look of generated dashboards. The draft moves the maroon
into a slim top ribbon, takes every gradient, shadow, stripe and rounded corner out, and lets
hairlines, a grey header band and type weight do the organising. Gold gets one job: "this needs you".

- **Master reference: IBM Carbon Design System.** Shell (48px header, 256px side menu), square
  corners, grey tile for clickable things, banded data table, 12px labels, regular-weight headings.
- **Second reference: GOV.UK Design System.** Square tinted tags, label-left / status-right rows,
  a header in the organisation's colour, fully outlined fields.

## Slop audit (before, verdict, change)

| # | CORE today | lookup_slop match and reading | Change in the draft |
|---|---|---|---|
| 1 | Home banner: maroon gradient with a gold glow, a ring, a faded 210px logo, role in a pill | "Hero-to-next-section transition" and "Above the fold": slop = a standalone block with a harsh break to the next section; great = the next section reads as a continuation. Also "Conventional elements": rigid title / body / button stack | Masthead on the page's own ground, date in mono, greeting 32px regular, welcome sentence beside the title, hairline below; modules follow directly |
| 2 | Left stripe on module tiles, top stripe on cards (`.tile`, `.sys-card`, `.fm-card`, `.hd-tile`, `.balance`, `.asset-card`, about 20 rules), 3px edge stripe on unread rows, active menu bar | "Side-tab accent border", similarity 0.80: "the most recognizable tell of AI-generated UI". Clear match | All removed. Clickable = grey fill; unread/flagged rows = a tint across the row; current menu row = grey fill and 600 |
| 3 | One radius family on everything (8/10/12/14/16px, 48 pill shapes), soft shadow on every card, lift on hover | "Components": good = identical padding and radius everywhere but "rigid, one-size-fits-all"; great = shape adapts to content within one language | Radius 0 throughout (170 hard-coded corners squared by a generated sweep); no resting shadow; hover changes fill. Tiles, panels, figure cells and rows now differ by treatment, not by decoration |
| 4 | Icon in a tinted rounded square beside every title; gradient icon boxes in blue, teal, orange, indigo on integration cards, each card tinted and dotted, a dot travelling along a wire | "Color application" / "Brightness": slop = colours with unrelated brightness and no hierarchy | Icons drawn bare; integrations and tools use the same neutral tiles as modules; per-service colours, dot fields, wire and animation removed |
| 5 | Pills everywhere: badges, chips, counts, circular outlined buttons in the top bar | "Components" (as 3) and "Logo-to-menu ratio": slop = a tall header with dead air; great = "a single, slim horizontal ribbon" | Square tags without borders; top bar is a 48px ribbon (was 64px) with square borderless actions and a 24px mark |
| 6 | Figures as a row of separate white boxes | "Spacing": slop/good = every block the same weight, "predictable and visually flat"; great = dense parts balanced by calm ones | One ruled strip with shared hairlines, 28px light figures; only the cell that needs action is tinted |
| 7 | DM Sans 700 for all headings, uppercase tracked grey labels, Tailwind grey-blue neutrals (#f5f6f8, #e5e7eb, #111827), navy dark mode | "Section layouts": slop = "template-based… could come from any builder" | IBM Plex Sans, headings regular weight, all labels sentence case, neutral greys, neutral dark mode, Plex Mono for codes |
| 8 | Centred empty states with a tinted icon disc (Chat welcome, `.empty`) | "Send message / contact form": slop = a single centred column | Left-aligned, no disc |

Re-check after drafting (four `lookup_slop` calls on the new masthead, tiles, figure strip/tags,
table/menu): no dimension describes a remaining tell. The side-tab dimension still comes back as
nearest match because the queries mention stripes; the draft has none on cards. Kept on purpose:
the status colour on kanban column heads (it is data) and neutral quote/timeline rules.

## Type and colour decisions

| Decision | Value | Source | Licence |
|---|---|---|---|
| Interface face | IBM Plex Sans 300/400/500/600 | Carbon's own face | SIL OFL 1.1, self-hostable |
| Codes, reference numbers, home date | IBM Plex Mono 400/500 | Already in `public/fonts` | SIL OFL 1.1 |
| Replaced | DM Sans | CORE today | SIL OFL 1.1 |
| Scale | 12/16, 14/20, 16/22 (600), 20/28, 28/36, 32/40 (regular) | Carbon productive scale; 20/28 regular and 12/16 measured | |
| Brand | maroon `--brand` #5D0013, gold `--accent` #C28618, read as variables | CORE | |
| Ink and greys | #161616, #393939, #525252, #8D8D8D, #E0E0E0, #F4F4F4, #E8E8E8 | Carbon, measured | |
| Tag tints | #CFE4DC, #F4D7D7, #D2E2F1; text #0E6027, #A2191F, #0F385C, #7A3C1C | GOV.UK tags and Carbon tags, measured | |
| Dark mode | #161616 page, #262626 panel, #393939 band, #F4F4F4 / #C6C6C6 text | Carbon gray-100 tokens (published, not measured) | |

Draft renders load the fonts from Google Fonts; to ship, add the Plex Sans files to `public/fonts`
with `@font-face` (the page's Content-Security-Policy would block Google Fonts anyway; the render
script bypasses it).

Accessibility: 34 colour pairs computed in `contrast.json`. Lowest text pair 5.77:1 (danger tag);
field outline 3.32:1; dark mode lowest 6.26:1. One existing failure is fixed: white numerals on
gold badges were 3.13:1 and are now ink on gold, 5.79:1. Focus is a 2px ring everywhere (white
inside the ribbon). All ten screens at 390px: no sideways scroll (`renders/report.txt`).

## What needs markup or script later

- Self-host IBM Plex Sans; add `@font-face`; drop the Google import.
- Fold the overrides into `styles.css` itself (the sweep list in `draft.css` names the 170 rules) and
  delete the dead rules: gradients, `--int` colours, `.int-wire`, `.int-dot`, `.hero-mark`.
- Remove from markup what the draft only hides: the hero's faded mark image, the integration
  "link" drawing, the Chat welcome disc, icons in home section heads.
- Home: the welcome sentence and role would sit better as one line of facts (role, open tickets,
  tasks due); needs a change in the launcher view.
- Dialog footer: Carbon's full-width paired buttons need a footer class.
- Top bar on a brand colour needs a rule for a customer's uploaded logo and for a light brand
  colour (see risks).
- Per CLAUDE.md, shipping this means retaking every guide screenshot (175 in the ERP manifest),
  a "what's new" line, and the same for ATLAS if it shares the stylesheet.

## Risks and open points

- **The reference choice is unranked** (see top). This is the main thing to revisit.
- **Customisable brand colour:** the ribbon uses `--brand` with `--brand-ink` text. A company that
  sets a pale brand colour, or uploads a dark logo, could get a poor ribbon; needs a contrast check
  in Settings & branding.
- **Coverage:** ten screens were rendered and looked at. Not looked at: Sales & CRM, Service Desk,
  Assets, Payroll and payslip, Documents, PDF Studio, the room plan in detail, sign-in, the public
  `/support` and `/event` pages, `help.css`, print styles. The sweep and tokens reach them, so expect
  rough edges there.
- **Square everything** is a strong move. If it reads as too severe, a 2px radius on fields and
  buttons only is the fallback; it is a two-token change.
- **Dark mode primary button:** maroon on #262626 has a weak edge (text is fine); the draft adds a
  lighter outline. Same weakness exists today.
- **Possible existing bug, not caused by the draft:** on Chat at 390px the conversation list is
  wider than the screen (search field and "New chat" run past the right edge) in the before render
  too. Worth checking on a real phone.
- ATLAS (`lms/`) was not rendered; the stylesheet header says the design system is shared.

## Files

- `draft.css` (built), `draft.src.css` (hand-written part), `build.mjs` (adds the corner sweep)
- `BRAND.json`, `contrast.json`
- `study/`: reference screenshots, `measured.json`, `pairs/` (5 reference-beside-draft images)
- `renders/`: 10 screens, each `-before.png`, `-after.png`, `-before-390.png`, `-after-390.png`;
  `-after-dark.png` for home, employees, control, chat, admin; `report.txt`
- `render.mjs`, `study.mjs`, `study2.mjs`, `dom.mjs` (scripts)

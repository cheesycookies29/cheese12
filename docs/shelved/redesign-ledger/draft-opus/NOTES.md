# CORE re-skin, draft "Ledger" (opus)

A single override sheet (`draft.css`) loaded after `public/css/styles.css`. Nothing in the repository
was changed. The renders show real CORE screens with the demo data, before and after.

## Direction

CORE should read like a well-kept company register, not a template dashboard. That means paper-white
sheets ruled with hairlines, warm ink-dark type, and maroon used only as the ink of action (links,
the primary button, where you are, your own chat messages). Gold is kept for "look here": the
focus state, cells that need attention, your pinned star and counts that wait on you. Nothing on the
page is only there to decorate. The structure comes from the **GOV.UK Design System**, a system made
for services people have to use: square silhouettes, tables ruled with 1px lines, underlined links,
a 2px keel under buttons and a focus state you cannot miss. The density comes from the **Stripe API
reference** (14/20 body, 4px corners, a tinted sidebar item). One cross-industry move comes from
**Are.na**, an archive and collections tool: a small label over a 1px rule with the content beneath.
That move replaces every boxed KPI card and turns the module grid into an index.

## Method, and a gap you should know about

- I read the Taste Engine `taste-director` and `brand-search` skills and followed them, adapted to
  re-skinning an existing app.
- **`search_brands` and `extract_website` both failed with "insufficient credits"** (the account is
  out of Taste Engine credits: https://engine.tastelabs.com/app/settings/plans), and no earlier
  extractions existed. Because of that, the references were **not** taken from the corpus. I chose
  them myself, which goes against the skill's "do not design from memory" rule. To keep the
  evidence real, I captured each one with Playwright (`tools/study.mjs`, `tools/probe.mjs`):
  screenshots plus the computed CSS of its real components (sizes, rules, radii, keels, focus
  styles, tag colours). Those captures are in `study/*.png|json`. The intended queries were:
  1. Product: "enterprise ERP / internal operations tool for a Philippine technology company, dense,
     trustworthy, calm, editorial". Evidence set: GOV.UK Design System (rank 1, master) and Stripe
     API docs (rank 2). I also looked at Mercury (a marketing hero with no app anatomy) and the
     Guardian (a consent wall covered the page). Both were set aside.
  2. Cross-industry: "archive / collection catalogue: labelled columns over hairline rules". Evidence:
     Are.na (about + explore). V&A Collections was blocked by a consent dialog, so I set it aside.
     The auto-mode guard refused clicking "accept cookies" on third-party sites, and I did not work
     around it.
- `lookup_slop` (free) ran in two passes: on CORE as it is today, and again on each new choice.
- Evidence pairs (source crop beside draft crop) are in `study/pairs/`: table, labels/stats,
  button, sidebar, tabs.

## Slop audit (before → verdict → change)

| # | Before (CORE today) | lookup_slop verdict | Change in the draft |
|---|---|---|---|
| 1 | Home hero: full-bleed maroon gradient, a radial gold glow, concentric rings and a huge faded CORE mark. Greeting in a pill-badge stack | 12 "Hero-to-next-section": harsh break, independent blocks; 06 logo ratio | A left-aligned masthead on white: the date in Plex Mono, the greeting at 36px in ink, the intro, and the role as an underlined link. One 1px rule closes it. No gradient, watermark or rings. The page now continues from the masthead without a break |
| 2 | 4-5px coloured top bars on module, tool and form cards, and a 3-4px left stripe on compact tiles | 24 "Side-Tab Accent Border": "the most recognizable tell of AI-generated UI" | Every stripe is removed. Hierarchy comes from type and rules ("great": restrained brand use, spacing, content hierarchy) |
| 3 | Icons in tinted rounded squares on every tile, card, list row, form and menu item. Gradient icon boxes with glow on C-suite, integrations and PDF Studio | 24/05: a decoration used in place of design; components from different kits | Icons are bare 1.75-stroke glyphs: maroon for things you can open, muted for locked ones. A service keeps its own colour on its glyph only. No gradients and no glow |
| 4 | Integration cards: a gradient wash, a dotted corner pattern, coloured chips, a gradient top bar and a travelling-dot animation | 24 + 23 "Section layouts: template-based" | A plain sheet. "Coming soon" shows as a dashed outline. The feature chips became a dotted inline list ("Sign-in · Outlook · Calendar · Teams"). The wire is static and grey |
| 5 | 12-16px radius and soft shadows on everything; cards lift 2px with a big shadow on hover | 05 "Components": one-size-fits-all | Radius by role: tags 2px, controls and sheets 4px, dialogs 8px, avatars round. Sheets have no shadow; only things that float get one. Hover changes the border colour and nothing lifts. Second pass: integrations and tools now use a wide two-column shape while modules stay tall cards (05 "great": shape follows content) |
| 6 | Pills (999px) for badges, filters, role counts, chips, chat composer and nav counts | 05; c02 colour-only meaning | GOV.UK tags: 2px corners, a tint with dark text, sentence case, 7-11:1 contrast. Filters and segmented controls use 4px corners, and their "on" state is a brand tint rather than a solid maroon fill |
| 7 | Boxed KPI cards in a row; "attention" cards with a coloured top border on a gold tint | 24 + 01 "safe box" | A ruled strip: label and figure under a 1px rule (Are.na), with no boxes. Attention cells keep a pale gold field behind the figure, and their rule turns gold. The meaning is also carried by the label, not by colour alone. Second pass: confirmed |
| 8 | DM Sans everywhere, 700-800 weights, uppercase tracked labels (nav headings, table heads, "TODAY", stacked-table labels) | 23 template sections; 13 conventional elements | IBM Plex Sans at 400/500/600, with Plex Mono for record codes, dates and counts. Every label is sentence case. Table heads are 12.5px semibold over a strong rule (GOV.UK) |
| 9 | Cool Tailwind greys (#F5F6F8, #E5E7EB, slate/navy dark mode #0B1120) next to a warm maroon | c04 "Undertones: random strangers" | Neutrals derived in OKLCH at hue 40 with very low chroma, so canvas, rules and ink share the maroon's warmth. Dark mode is warm near-black, not navy. Second pass: c04 "great" (shared undertone) |
| 10 | Top bar: 64px, five bordered circles, red count bubbles | 06 "Logo ratio": tall bar, dead air | A 56px ribbon: 28px mark, square ghost buttons, counts as small maroon squares in Plex Mono. On the CORE home the bar's contents now line up with the content column (08 "good") |
| 11 | Headcount bars with a maroon→gold gradient in pills | c02/c05 | One flat brand fill with square ends |
| 12 | Every section and page title starts with an icon | 13 conventional elements | Leading icons in h1 and section h2 are hidden; the sidebar keeps its icons |
| 13 | Centred empty states with a big faint icon | 03 "Alignments: everything centred" | Empty states are left-aligned with no icon |

Remaining "good, not great" verdicts that I left on purpose: the top bar keeps logo-left / tools-right
(09/08), which is an app convention that the master also uses. Module cards in the sliding row are
still one size (05 "good").

## Type and colour decisions

| Role | Value | Source | Licence |
|---|---|---|---|
| UI sans | **IBM Plex Sans** 400/500/600 | Every reference uses one grotesque for everything. Plex has tabular figures and an institutional, technical voice. DM Sans is the geometric default | SIL OFL 1.1. Loaded from Google Fonts in the draft only; ship it self-hosted as woff2 |
| Mono | **IBM Plex Mono** 400/500 | Stripe sets identifiers in mono inline with the text | SIL OFL 1.1; **already self-hosted** in `public/fonts` (with OFL.txt) |
| Scale | display 36/40, h1 24/32, h2 16/24, h3 13/20, body 14/20, small 12/16, table head 12.5, figure 28 (24 on Event control) | Stripe 24/32, 16, 14/20, 12/16; GOV.UK × 14/19 for display and figures | |
| Brand | `--brand` #5D0013, `--accent` #C28618 (unchanged; still read from Settings & branding) | CORE | |
| Ink / text-2 / muted (light) | #191513 / #393432 / #69615F → 18.1 / 12.3 / 6.0 : 1 on white; muted is 5.4:1 on surface-2 and 5.2:1 on the gold attention field | GOV.UK #0B0C0C, Are.na #333 / #696969, warmed | |
| Canvas / sheet / rule / strong rule | #F9F7F6 / #FFF / #E3DEDD / #D0CBC9 | Stripe's tinted canvas, Are.na #DEDEDE, GOV.UK #CECECE, warmed | |
| Dark | bg #110D0C, sheet #191514, text #ECE7E5 (14.8:1), muted #A7A09D (7.0:1), maroon text #EBA0A8 (8.7:1), primary fill = brand mixed 20% toward white (white text 8.1:1) | derived in OKLCH | |
| Focus | gold outline (darkened 10%, 3.6:1 on canvas) plus a 2px ink ring. Links get a gold field with an ink bar under them; buttons turn gold with ink text and an ink keel (see `renders/focus-after-crop.png`) | GOV.UK focus anatomy in CORE's gold | |

Every value and its citation is in `BRAND.json`. The helpers that compute contrast and OKLCH values
are in `tools/color.mjs` and `tools/palette.mjs`.

## Accessibility checks

- Body text is at least 5.2:1 everywhere I measured (lowest: muted on the gold attention field),
  large text is well above 3:1, and status tags are 6.7-11.4:1.
- The focus state is visible on links, buttons, inputs, nav and chat rows (`renders/focus-after.png`).
- At 390px the render script measured `scrollWidth - clientWidth` on every screen and reported no
  sideways scroll. I looked at every after image.
- A bug I found and fixed: CORE's `fitFigures` (ui.js) marks a figure "wide" when it overflows its
  cell minus 24px. Cells with 2px side padding were therefore always marked wide, so the phone showed
  one figure per row. The cells now have 12px sides.

## What would need markup changes later (not done)

1. **Home masthead**: today the greeting is the only content. A real ledger masthead would put two
   or three facts for this person on the right (pending approvals, today's clock-in, unread
   messages) on the same baseline. That needs new markup in the launcher view.
2. **Compact module index**: the star button sits inside a `.sys-mini-slot`. In the index layout it
   would be better as a trailing column. That works now, but the hit area is cramped on phones.
3. **Integration cards**: the CORE-mark → wire → service cluster is three spans of decoration. A
   plain "Microsoft 365 · coming soon" row would say the same; drop the `.int-link` markup.
4. **Section icons**: hiding leading icons with CSS leaves the `<svg>` in the DOM (`aria-hidden`, so
   harmless). Remove them in the templates.
5. **Self-host Plex Sans**: add `IBMPlexSans-{Regular,Medium,SemiBold}.woff2` and its OFL text to
   `public/fonts`, plus `@font-face` rules. Then remove the Google Fonts `@import`. The renders injected it
   with CSP bypassed; CORE's page policy would most likely block it.
6. **Badge colours in JS**: some screens pick badge classes (`.badge.blue` for "Open") where a GOV.UK
   tag would use neutral grey. A small mapping pass would cut the colour noise.
7. **Event control "attention" cells**: these would read better as a separate "Needs you" group
   before the counts. That is a reorder in the markup.

## Risks

- **Specificity drift**: styles.css has about 4,900 lines and many later per-module overrides. I
  checked the 10 screens in the renders; the other modules (assets, desk, documents, CRM, payroll,
  PDF Studio, room plan) were not rendered and may keep some pills, tiles or uppercase labels.
- **Font change**: Plex Sans is narrower than DM Sans. Some labels sized to the old metrics will
  re-wrap: fewer wraps in general, but check printed payslips and PDFs. The payslip block keeps its
  own colours.
- **Link underlines**: links in running text (`p`, `li`, `.muted`, `small`, `.notice`) are now
  underlined, GOV.UK style. Table titles, nav, tabs and rows are excluded. Some inline links in
  unusual containers may still show without an underline.
- **Brand changes from Settings & branding**: every tint, keel and dark-mode fill derives from
  `--brand` and `--accent` with `color-mix(in oklch, …)`, so another company colour still works.
  Very light brand colours would need a contrast guard on the primary button text.
- **Focus on autofocused fields**: chat and dialogs autofocus their first field, so the gold focus
  ring shows as soon as they open. That is intended, and it is visible in the chat render.
- **ATLAS (`lms/`)** shares this design system. The draft was only applied to the ERP; ATLAS would
  need the same pass, and its user guides would need new screenshots (CLAUDE.md).
- **Process**: the reference set is my own choice, captured by hand, not taken from the Taste
  Engine corpus (out of credits). Re-run the searches once credits are back and compare.

## Files

- `draft.css`: the override sheet (tokens first, then the shell, surfaces, controls, tables, tags,
  figures, dialogs, CORE home, admin, Event control, chat, phones, and the second-pass fixes)
- `BRAND.json`: the design system, with every value cited
- `study/`: reference captures (png + computed-style json) and `study/pairs/` (source beside draft)
- `renders/<screen>-before.png`, `-before-390.png`, `-after.png`, `-after-390.png`;
  `home-after-dark.png`, `event-control-after-dark.png`; `focus-after.png`, `focus-after-crop.png`
  Screens: home (compact, the demo's default), home-cards, hr-employees, hr-dashboard,
  projects-list, form-dialog (new support ticket), event-control (eventlead.demo), chat,
  admin-dashboard
- `tools/render.mjs` starts its own CORE on a random port in 41000-49000 with a data folder under
  this draft's own folder, then deletes the folder. It renders the before and after shots
  (`node tools/render.mjs [screen…] [--only-after]`). `tools/study.mjs` and `tools/probe.mjs`
  capture the references. `tools/color.mjs` and `tools/palette.mjs` compute the colours.

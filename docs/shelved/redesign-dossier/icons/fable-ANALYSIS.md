# A coloured icon pack for CORE: analysis and recommendation

Draft by Fable, 1 December 2026. Nothing in /home/user/cheese12 was changed; the draft lives in this folder.

## Recommendation in one paragraph

Use **Phosphor Icons, duotone weight (MIT)**, vendored as plain SVG markup, with the second tone wired to
the company's accent colour. Colour goes only where people navigate: **module and tool tiles, the module
switcher, sidebars, Admin panel tiles, empty states and file-type icons**. Toolbars, buttons, the rich text
editor, table actions and inline icons stay in one colour (the same Phosphor family, tone hidden).
Runner-up: **Fluent UI System Icons, color variant (MIT)**, for module tiles only, if the company wants
fixed, multi-hue "app icons" rather than brand-tinted ones.

## What CORE has today

- 114 own line icons, 24×24, 1.75px stroke in `currentColor` (public/js/icons.js, 12 KB). 75 of the names
  are called by name in public/js; the rest come through tables (module glyphs, file types, editor tools).
- Icons sit in three kinds of places: (1) tinted tiles (`.sys-ic`, `.mod-ic`, `.item-ic`, `.ic-box`,
  `.form-ic`: brand-soft square, brand-coloured icon), (2) sidebars, (3) inline at 9 to 18px in buttons,
  toolbars, badges ("Coming soon" lock at 11px).
- Brand maroon `--brand` and gold `--accent` are set per company (Admin panel → Settings & branding); every
  shade is mixed from the two; light and dark mode. Documents already colours file tiles per type
  (`.dm-ic.f-pdf` and so on).
- Constraints: no runtime dependencies, works offline, plain SVG markup, licence file beside the vendored
  code (as public/js/vendor/jsQR.js). test/integrations.test.js reads icons.js and expects each glyph as
  `\n  name: '` (the draft keeps that shape); test/projects-icons.test.js checks every project icon exists.

## How the packs were compared

- Licence, set size and average markup size: read from each pack's npm package (the `@iconify-json/*`
  mirrors, fetched 1 Dec 2026, which carry the upstream licence and every icon's SVG body).
- Coverage of CORE's 114 names: counted by script (tools/coverage.mjs, results in tools/coverage.json):
  a name counts when the pack has an icon under one of the usual names for it. It is a name match, so
  it undercounts packs with unusual naming (emoji sets, Streamline) and says nothing about style fit.
- Look: 18 representative CORE icons drawn from each finalist at 40px tile, 22px and 16px, light and
  dark: **renders/candidates-sheet.png**.
- Stars and repository state: GitHub pages on 1 Dec 2026 (the GitHub API was not available in this
  session, so stars are only given where a page was read; "n/c" = not checked).
- Style risk: Taste Engine `lookup_slop`, two queries (below).

## Candidates

| Pack | Licence, duty | Maintenance | Icons (coloured variant) | CORE names covered (of 114) | How colour works | Avg SVG body |
|---|---|---|---|---|---|---|
| **Phosphor duotone** | MIT. Keep the licence file. | @phosphor-icons/core 2.1.1, Mar 2024: stable, slow. Core repo 413 stars, not archived. | 1,512 (each also in 5 other weights) | **110 by script; 111 in the draft** (3 kept as CORE's drawings) | One colour + a second layer at 20% opacity, both `currentColor`: trivially driven by CSS variables | 549 B |
| **Fluent UI System Icons, color** | MIT. Keep the licence file. | @fluentui/svg-icons 1.1.347, 18 Nov 2026: very active. 11.0k stars. | 890 files, 199 distinct icons | 44 | Fixed multi-stop gradients (Microsoft's palette); cannot follow the brand colour | 1,793 B (gradients with ids) |
| Fluent Emoji flat | MIT | n/c | 3,145 | 37 | Fixed emoji colours | 2,730 B |
| Icons8 Flat Color Icons | "MIT or Good Boy License" | Last npm release 2017: finished, unmaintained. 2.2k stars. | 329 | 40 | Fixed flat Material-2014 palette | 449 B |
| IconPark | Apache-2.0 (keep licence + notices) | @icon-park/svg 1.4.2, Jul 2022. **Repository archived by ByteDance on 8 Dec 2025.** 9.0k stars. | 2,658, four themes each | 98 | Up to 4 colours per icon, set by the generator (its runtime) or baked into the SVG; default is blue #2F88FF + black line | 504 B |
| Solar bold-duotone | **CC BY 4.0: visible credit to the author (480 Design) required** | Figma community file; no code repository of record | 1,753 | 92 | `currentColor` + opacity layer; tintable | 1,469 B |
| Streamline free sets (Core, Flex, Plump, Ultimate "color") | **CC BY 4.0: credit and link required**; full sets are paid | Vendor-maintained | 1,000 to 2,000 each | 14 to 17 by name (odd naming; real coverage higher but well short) | Fixed blue-ish palettes | 544 to 1,344 B |
| Twemoji | Code MIT, **graphics CC BY 4.0 (credit)** | @twemoji/svg 15.0.0, Dec 2023 (community fork) | 3,988 | 37 | Fixed emoji colours | 2,334 B |
| OpenMoji | **CC BY-SA 4.0: credit and share-alike** (changed icons must carry the same licence) | 17.0.0, Apr 2026 | 4,549 | 49 | Fixed colours + black outline | 1,869 B |
| Noto Emoji | Apache-2.0 (graphics), OFL for the font | Google | 3,729 | 37 | Fixed, shaded emoji | 6,353 B |
| Carbon icons / pictograms | Apache-2.0 | @carbon/pictograms 12.88.0, Nov 2026: active | 2,644 icons; pictograms are a separate, larger-format set | 102 (icons) | **Monochrome only**; pictograms are 32/48px line art, not for 16 to 24px | 380 B |
| Tabler (filled) | MIT | 3.55.0, 1 Dec 2026: very active | 1,407 filled (6,898 in all) | 77 filled, 112 with outlines | Monochrome `currentColor`; "filled" is solid, not coloured | 403 B |
| Iconoir | MIT | 7.12.2, Nov 2026: active | 1,671 | 84 | Monochrome | 329 B |
| Material Symbols | Apache-2.0 | 0.49.0, Nov 2026: active | 15,806 entries (all styles) | 99 | Monochrome (fill axis); two-tone only in the old Material Icons | 431 B |
| Duo Icons (found while searching) | MIT | small project | 91 | 23 | `currentColor` + opacity layer, like Phosphor | 591 B |

Missing names per pack are listed in tools/coverage.json.

### Reading the table

1. **Only four packs are both coloured and cover a business app's vocabulary**: Phosphor duotone, IconPark,
   Solar duotone and (partly) Fluent color. The emoji sets and the fixed-palette sets cover about a third
   of CORE's names: no text formatting, no table tools, no chevrons, no "inbox", "layers" or "toggles".
   Using one of them means two icon families side by side on every screen.
2. **Fixed colours fight the product's own colour system.** CORE lets each company set its brand and
   accent. A pack with baked-in blue/orange/green gradients (Fluent color, Icons8, Streamline, emoji)
   stays Microsoft-blue next to a maroon or a green company. On the contact sheet the fixed sets also
   need a neutral tile behind them; on CORE's brand-tinted tiles they clash.
3. **Dark mode.** Tintable packs follow `--brand-text`/`--accent` and stay readable. IconPark's default
   black outline disappears on dark tiles (see the sheet) unless every icon is re-coloured at build time.
   Fixed sets are mostly fine on dark, apart from dark-grey details (Twemoji gear, Fluent Emoji people).
4. **Licences.** MIT/Apache: Phosphor, Fluent, Icons8, IconPark, Carbon, Tabler, Iconoir, Material, Noto.
   Credit duty (CC BY 4.0): Solar, Streamline free sets, Twemoji graphics: a visible "Icons by …" line in
   the app (About or footer) for a self-hosted product that also ships as an installer. Share-alike
   (CC BY-SA 4.0): OpenMoji: avoid.
5. **Weight at 16 to 24px.** Phosphor regular/duotone is a 1.5px line at 24px (CORE today: 1.75px), with
   the same rounded caps and joins as CORE's drawings, so the change of family is quiet. Solar bold-duotone
   is solid and heavy; it reads well in tiles but turns the sidebars and toolbars black. Fluent color is
   drawn for 16 to 48px and is crisp, but only as an "app icon", not as a toolbar glyph.
6. **"AI-made / generic" risk.** `lookup_slop("multi-colour flat emoji-style icons in a business app")`
   and `lookup_slop("duotone icons tinted with the brand colour, icons in tinted rounded square chips on
   cards")` returned the same nearest dimensions: colour *brightness* and *undertone* "shared DNA"
   ("colors feel like random strangers pulled from different palettes" is the slop pole; "restrained
   brand-color use" the great pole), colour-blindness (meaning must not rest on hue alone), component
   consistency, and the side-tab accent border. Read against the candidates: fixed multi-hue and emoji
   sets sit at the slop pole in a maroon-and-gold product (many unrelated hues and brightness levels);
   a two-tone set driven by the product's own two colours sits at the other pole by construction. The
   side-tab dimension is about CORE's existing compact tiles (a 3px brand stripe on the left edge), not
   about icons: worth a look in its own right, outside this task. Emoji in an ERP also changes the
   tone of voice: fine in Chat reactions (already emoji), wrong on Payroll.

## Recommendation: Phosphor duotone

- **Licence**: MIT, no credit line needed; the licence file ships beside the vendored code.
- **Coverage**: 111 of 114 names (106 direct, 5 near matches noted in MAPPING.md). Three table-editing
  pictures (delete row, delete column, horizontal rule) do not exist in Phosphor; CORE's own drawings are
  kept for them at Phosphor's line weight.
- **Colour follows the company**: the tone layer takes `--accent`, the line takes the tile's text colour
  (`--brand-text`), so a company that changes its colours gets matching icons with no work, in light and
  dark mode. Two colours from one family: the brightness/undertone test passes by construction.
- **One family everywhere**: the same shapes serve as quiet one-colour icons in toolbars (tone hidden) and
  as two-tone icons in tiles. No second pack for the editor.
- **Size**: 118 icons vendored (90 duotone, 28 regular), 55 KB raw, about 17 KB gzipped, against 12 KB
  today. Only the icons in use are vendored (tools/build.mjs regenerates the file from the npm package).

### Where colour is used, and why

| Place | Treatment | Why |
|---|---|---|
| Module and tool tiles (CORE home cards and compact, module switcher, sidebar module header, Admin panel tiles, notification module badge) | Brand line + accent tone at 50% (72% in dark mode); white line + accent tone on filled brand tiles; white tone on gold and integration tiles; grey with a faint tone when locked or "coming soon" | These are what people look for first. Colour marks "this is a place", and the locked state stays visibly quieter. |
| Sidebars | Text-colour line + accent tone at 40%, 75% on the current page | Helps scanning a list of 12 to 16 items without turning it into a colour chart. |
| File types (Forms & downloads, Chat attachments, Documents, shared links) | Fixed colour per type (PDF red, Word blue, Excel green, PowerPoint orange, picture violet, video pink, audio teal, ZIP amber), with the type also written on the page shape (PDF, DOC, XLS, PPT) | The one place where a fixed palette is a convention users already know. Shape and letters carry the meaning too, so it does not depend on hue (colour-blindness dimension). Same colours Documents already uses. |
| Empty states | Accent tone at 30% | A little warmth where a page has nothing else. |
| Pinned / favourite star | Full tone | Replaces today's `fill: currentColor`. |
| Toolbars, buttons, rich text editor, table actions, badges, inline icons, top bar | **One colour, no tone** | These are verbs, repeated dozens of times per screen. Coloured, they would outshout the content and the status colours (green/amber/red badges) that carry real meaning. |

No per-module hues (HR blue, Finance green …): that would bring back the "strangers from different
palettes" problem and collide with status colours and with the company's branding.

### Risks and open points

1. **Lighter line than today** (1.5px vs 1.75px at 24px). The draft adds a 3-unit hairline in CSS to
   match the old weight and a heavier one under 15px (class `ic-s`), because Phosphor at 9 to 12px (the
   "Coming soon" lock) is too thin. It works in the renders; the alternative is to vendor Phosphor's
   *bold* weight for the handful of tiny icons.
2. **Phosphor's duotone arrows and carets** outline a filled arrowhead; without the tone they read as
   "play" triangles. The draft takes 28 line-only icons (arrows, ticks, text formatting) from the regular
   weight instead. Anyone adding an icon later must make the same choice (noted in the vendored file).
3. **Slow upstream** (last core release March 2024). Acceptable for a vendored, finished set; new
   pictures CORE needs later may have to be drawn in-house, as the three table tools are now.
4. **Subtle by design.** Gold at 50% on a brand-soft tile is a quiet change, not a makeover. If the
   brief is "make it look more colourful", raise `--ic-chip-o`, or take the runner-up for module tiles.
5. **Accent colours chosen by a company** may be pale (yellow on white): the tone is decoration, the
   line carries the shape, so legibility does not depend on it.
6. **Screens to retake**: every guide screenshot shows icons, so a real change means retaking all of
   `public/help/img` (npm run guides:screenshots), a line in docs/guides/whats-new.md, and the ATLAS app
   (`lms/`) has its own copy of the icons to decide on.
7. **Four views were touched in the copy** to point file types at the new names (forms.js, documents.js,
   chat.js, share.js). Without those edits everything still works; file types just keep the generic
   page / table / slides pictures.
8. `:has()` is used to neutralise the tile behind a file-type icon (styles.css already uses `:has()`).

## Runner-up: Fluent UI System Icons, color (MIT)

Polished, actively maintained, MIT, and it reads as "enterprise" at once. It loses on three counts:
199 distinct icons cover 44 of CORE's names (no layers, folder, wallet, chart by those names, no editor
or arrow glyphs), so it can only ever dress the dozen module tiles while a second family does the rest;
its colours are Microsoft's and ignore the company's brand; and the gradients carry `id`s that must be
made unique when several copies of one icon are on a page (inline SVG). If chosen: module and tool
tiles only, on neutral tiles, with Phosphor (regular) for everything else.

Third: **IconPark** (Apache-2.0) has the right idea (two-tone and four-colour themes from one source,
98 names covered) but the repository was archived in December 2025 and the colours are applied by its
JavaScript runtime, which CORE would have to re-implement at build time.

## What the draft contains

- `app/`: a copy of CORE with the change (public/js/icons.js, public/js/vendor/phosphor-duotone.js +
  LICENSE, an "Icons" block at the end of public/css/styles.css, and the four file-type tables).
  test/projects-icons.test.js and test/integrations.test.js pass in the copy (9 of 9); the full suite
  and the guides were not run or retaken.
- `icons.js`, `icons.css`, `vendor/`: the same files on their own.
- `MAPPING.md`: every CORE name → Phosphor icon, with the substitutes.
- `renders/`: `<screen>-before.png`, `-after.png` (1440, light), `-after-390.png`, `-after-dark.png` for
  home-compact, home-cards, home-tools, module-switcher, hr-sidebar, projects-sidebar, forms (file-type
  icons on the home), documents (empty for this demo user: shows sidebar and empty state), chat,
  event-control, editor-toolbar (a task's comment editor), admin-panel; and `candidates-sheet.png`.
- `tools/`: map.mjs (the mapping), build.mjs (vendors the subset from `dl/phcore`, the unpacked
  @phosphor-icons/core 2.1.1), coverage.mjs + coverage.json and sheet.mjs (they read the @iconify-json packages, which were deleted after the count to save space: re-download to re-run), render.mjs (starts the copy on
  a temporary data folder and a random port in 41000 to 49000, demo data, demo users).

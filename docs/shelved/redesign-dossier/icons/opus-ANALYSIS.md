# ANALYSIS: a coloured icon pack for CORE

*Draft, 1 Dec 2026. Nothing in `/home/user/cheese12` was changed. The draft and its renders are in this folder.*

## Recommendation

**Phosphor Icons, Duotone + Regular (MIT), with the duotone layer wired to CORE's brand variables.**
Outlines stay in the brand colour (`--brand-text`, as today), and the second tone takes the accent
(`--accent`, gold by default). Colour appears only where an icon *stands for something*: modules, tools,
integrations, admin tiles and kinds of file. Toolbars, buttons, menus and the sidebar stay one colour.

**Runner-up: IconPark multi-colour (Apache-2.0).** Its four colour slots can be wired to the same CSS
variables, and it looks the most "coloured" of the brand-able sets. But its line is heavy at 16 px, it has no
table row or column icons, and the repository was **archived in December 2025** (last npm release July 2022).

Fluent UI System Icons **Color** comes third. It is the best maintained of the truly multi-colour sets, but
its colours are fixed Microsoft blues and purples, so it can't follow a company's brand.

## What CORE needs (from the code)

- **114 icon names** in `public/js/icons.js`. They are 24×24 outline icons, 1.75 stroke, `currentColor`,
  inline SVG through `icon(name, size)` / `iconSvg()`. They are drawn at 9–26 px: lock badges at 9–12 px,
  toolbars at 15–16 px, the sidebar at 18 px, module tiles at 20–26 px.
- **Icons sit on very different grounds:**
  - soft brand tint with a brand-coloured line (`.sys-ic`, `.mod-ic`, `.form-ic`, `.chat-file-ic`);
  - solid brand or gradient tiles with a white line (sidebar module header, C-suite gold, the four integration
    colours, PDF Studio red);
  - greyed "coming soon" tiles;
  - the toolbars of the rich text editor and PDF Studio.
- **The colour has to follow the company.** `--brand` and `--accent` change under Admin panel → Settings &
  branding, and dark mode redefines `--brand-text`, `--brand-soft` and `--surface`.
- **No runtime dependencies or CDN** (CLAUDE.md). A pack has to work as plain SVG markup vendored next to
  `public/js/vendor/jsQR.js`, with its licence file.

This rules out packs whose colours are baked in, unless the company is happy to have its icons in someone
else's palette. It also rules out icon fonts and React-only packages.

## Candidates

Coverage is "how many of CORE's 114 names have a plausible icon". For Phosphor it was **mapped and checked
by hand (112/114)**. For the others it is an **upper bound from a synonym search over the set's names**
(`tools/coverage.py`), followed by my judgement of clean matches. Sizes are the median SVG body in bytes.
Facts come from the npm registry (versions, dates, weekly downloads), the GitHub repository pages and the
Iconify JSON packages, all downloaded into `dl/`.

| Pack | Licence and attribution | Maintenance | Set size | Coverage of 114 | How colour works | Look at 16–24 px | Verdict |
|---|---|---|---|---|---|---|---|
| **Phosphor** duotone + regular | **MIT**: keep the copyright notice (vendored as `phosphor.LICENSE.txt`). No credit in the UI. | core 2.1.1 (Mar 2024; react 2.1.10 May 2025). 7.9k stars, about 3.0M npm downloads a week. Stable, but new icons are slow to arrive. | 1,512 icons × 6 weights | **112** (hand-checked; 2 kept as CORE's own) | One `currentColor` outline plus a 20 % layer. **We rewrite the layer to `class="ic-t"` and colour it with CSS variables.** It follows brand and dark mode. | Rounded and geometric, 1.5 px line. Close to CORE's own drawing, slightly lighter. Fill-based paths (no stroke). About 490 B each. | **Recommended** |
| IconPark (ByteDance) multi-colour / two-tone | **Apache-2.0**: keep the NOTICE and licence | **Repository archived Dec 2025.** Last npm release July 2022. 9.0k stars. | 2,658 | about 106–108 (no table row or column icons) | 4 colour slots (`#000`, `#2F88FF`, `#fff`, `#43CCF8`). **They can be wired to CSS variables** (I tested it in `sheet2.png`). | Bold 2 px line and chunky fills. Strong at 24 px, heavy and crowded in 16 px toolbars. About 420 B each. | **Runner-up** |
| Fluent UI System Icons, **Color** | **MIT** | Very active (1.1.347, 18 Nov 2026). 11k stars. | **199 colour icons** (890 files across sizes) plus about 20,000 monochrome | 69 upper bound, about 55 clean. No editor, arrow or file-type icons, so it would need Fluent Regular for the rest (that combination reaches 111). | **Fixed** gradients, with 4,187 `url(#id)` references. Gradient ids repeat when the same icon is inlined several times, and an icon that is `display:none` breaks the others. | Soft, glossy, unmistakably Microsoft 365. Clashes with maroon, and gets confused with CORE's own *Microsoft 365* integration tile. About 1.7 KB each. | Third: needs no recolouring, but it can't follow the brand |
| Fluent Emoji Flat | MIT | Active | 3,145 emoji | about 40 clean (85 upper bound; no UI glyphs at all) | Fixed | Playful emoji, about 2.6 KB each | Out: consumer and chat tone |
| Icons8 Flat Color Icons | MIT (npm says "MIT OR Good-Boy") | **Last release 2017** | 329 | about 60 clean | Fixed flat palette | 2014 Android look, dated | Out |
| Solar (480 Design), Bold Duotone / Line Duotone | **Unclear.** Iconify lists CC BY 4.0 (credit required). `@solar-icons/react` says MIT. The GitHub repository shows no licence file. | Figma community file, 393 stars. The npm wrapper is active (Nov 2026). | about 1,200 × 6 styles | about 100 | 50 % opacity layers, which can be wired like Phosphor's | Line Duotone is pretty and close to CORE. Bold Duotone is blobby (1.25 KB). | Out until the licence is settled. A good alternative if 480 Design confirms MIT. |
| Streamline free (Plump / Flex / Core **color**) | **CC BY 4.0: credit "Streamline" with a link** wherever the icons are shown (or in an about/licence page) | 2025 releases | 1,000–2,000 per set | about 85–100. Weak on text formatting and table tools. | Fixed blue pair (`#2859c5`/`#8fbffa`), which **can** be swapped for brand variables | Friendly and rounded, 1.4 KB each | Out: attribution duty and gaps for the same look Phosphor gives |
| Twemoji | Graphics **CC BY 4.0** (credit needed) | 15.0 (2023) | 3,988 | about 40 | Fixed | Emoji | Out |
| OpenMoji | **CC BY-SA 4.0: share-alike.** Recoloured or derived icons must be shared under the same licence. | Active (17.0, Apr 2026) | 4,549 | about 45 | Fixed | Hand-drawn emoji | Out: licence |
| Noto Emoji | Apache-2.0 (images) | Active | 3,729 | about 40 | Fixed, with gradients | 3D-ish emoji | Out |
| Carbon (IBM) pictograms and icons | Apache-2.0 | Very active | about 1,500 pictograms, 2,600 icons | about 105 (icons) | **Monochrome.** Pictograms are line illustrations meant for 32 px and up. | IBM look. Pictograms don't work at 16–20 px. | Out: not colour, wrong size |
| Tabler (outline + filled) | MIT | Very active (3.55.0 today, 6.4M a week) | 6,898 | about 113 | **Monochrome.** "Filled" is a weight, not a colour. | Stroke-based like CORE's, 2 px | Best choice for a *monochrome* refresh, but not this brief |
| Iconoir | MIT | Active (7.12.2, Nov 2026) | 1,671 | about 104 | Monochrome | Thin and elegant | Out: not colour |
| Material Symbols | Apache-2.0 | Active | about 3,000 × styles | about 111 | Monochrome (the fill axis is not a second colour) | Google look | Out |
| *Also found:* Hugeicons | MIT for the free stroke set; **duotone is Pro (paid)** | Active | 6,114 free | about 113 | Free set is monochrome | | Out |
| *Also found:* Duo Icons | MIT | Small project | **91 icons** | 47 | Duotone with `currentColor` | | Out: too few icons |

## Why Phosphor

1. **One family covers everything.** Phosphor covers 112 of the 114 names, including the editor's bold,
   italic, strike, H, lists, quote, table rows and columns, undo and redo. The same family supplies the
   coloured duotone for tiles and the plain regular weight for toolbars, so nothing looks borrowed. A colour-only
   pack such as Fluent Color (199 icons) or the emoji sets would leave toolbars, arrows and form controls to a
   second, unrelated set.
2. **The colour is CORE's, not the pack's.** Phosphor's duotone is a `currentColor` outline plus one light
   layer. Pointing the layer at `--accent` gives maroon and gold out of the box. A company that changes its
   brand and accent gets icons in its own colours, and dark mode is just two more variables. None of the
   fixed-colour packs can do this.
3. **It is the closest to today's look.** It has rounded joins and a line of about the same weight, so CORE
   stays recognisably CORE (compare `renders/*-before.png` with `*-after.png`). The redesign is a change of
   colour in a few places, not a change of style everywhere.
4. **The licence is clean (MIT).** No credit is needed in the UI and there's no share-alike. The licence file is
   vendored next to the icons.
5. **It's practical.** The 120 icons used come to 54.5 KB raw, **16.4 KB gzipped** (production Caddy runs
   `encode gzip`), against 12.5 KB for today's `icons.js`. That is one extra module request and no CDN.

## Where colour is used, and why (details in MAPPING.md)

- **In colour: module, tool and integration tiles, admin tiles, and kinds of file.** These are the places
  where the icon *is the label*: you scan a grid of modules or a list of files by picture. Colour helps
  recognition there and gives the CORE home some warmth without new elements.
- **Module tiles use brand line + accent fill**, not one colour per module. A rainbow of module colours
  would fight the integration cards (which already own blue, teal, orange and indigo) and the gold C-suite
  tile. It would also break the "shared DNA" of the palette (the Taste Engine's *Undertones* and
  *Brightness* dimensions).
- **Kinds of file use their conventional colours** (PDF red, Word blue, Excel green, PowerPoint orange,
  pictures violet, ZIP amber). These are the same hues CORE's Documents module already uses in
  `.dm-ic.f-*`. **The type is written on each icon** (PDF, DOC, XLS…), so the colour is never the only cue
  (the Taste Engine's *Color blindness* dimension).
- **Monochrome everywhere else:** the rich text editor and PDF Studio toolbars, buttons, menus, tabs,
  badges, sidebar links, chat thread avatars and 11 px lock badges. Colour there would be noise, would compete
  with the brand-red primary buttons and status badges, and costs legibility at 16 px. Two exceptions are
  kept deliberately small: the active sidebar link gets an 18 % fill of its own colour, and pinned stars fill.

## Style risk (Taste Engine `lookup_slop`)

- **"Duotone line icons tinted with brand colour and gold accent fill in soft tinted rounded tiles"**
  matched the palette dimensions (*Color harmony*, *Undertones*: "colours share DNA… feels custom, not
  formula-derived"). Brand-wired maroon and gold passes, because both colours come from the company's own
  palette.
- **"Multi-colour flat emoji-style icons in a business app"** and **"every module tile its own rainbow
  colour"** matched *Color blindness* ("relies on colour alone"), *Brightness* ("random brightness levels")
  and *Saturation* ("default digital light"). This is the main reason the fixed-palette packs (Fluent
  Color, Flat Color, emoji) are out, along with per-module colours.
- **"Reads AI-made or generic":** Phosphor is very widely used (about 3M downloads a week), so on its own,
  monochrome, it reads as "default SaaS". The brand-wired duotone is what makes it CORE's. Fluent Color would
  read as Microsoft, the emoji sets as a chat app, and Flat Color Icons as 2014.
- **Aside (out of scope):** the strongest match for every query was *Side-Tab Accent Border* ("the most
  recognisable tell of AI-generated UI"). CORE's compact module tiles and the Forms cards already carry
  thick coloured left or top borders. That is worth a look in a later pass. The icons don't add to it.

## Main risks of the draft

1. **The line is a little lighter.** Phosphor draws a 1.5 px line on a 24 grid where CORE draws 1.75. At
   9–12 px (lock badges) the icons look slightly thinner. If that matters, those few sizes could use
   Phosphor *Bold*.
2. **The icons are fills, not strokes.** CSS that styled `.ic` with `fill: currentColor` or `stroke-width`
   stops working. The draft fixes the pinned and favourite stars. **Not yet fixed:** PDF Studio's page-editor
   marks (`.ps-ed-mark svg { stroke-width: 3 }` for check, x and dot) now draw at Phosphor's weight. Either
   keep CORE's own three mark drawings, or use Phosphor Bold for them.
3. **Some meanings move:** `toggles` becomes one switch instead of two, `smilePlus` loses its plus,
   `help` and `quiz` share a glyph, and `rowDelete`/`colDelete` stay CORE's own (see MAPPING.md).
4. **A source-grep test breaks:** `test/integrations.test.js` greps `icons.js` source for `\n  mail: '`. It
   needs a one-line change (done in the copy). With that change, **all 810 tests pass** in the copy.
5. **Accent contrast depends on the company's colours.** If a company picks an accent close to its brand,
   the second tone loses contrast. The outline carries the meaning, so the worst case is a plainer icon,
   never an unreadable one.
6. **Phosphor's cadence is slow** (last new icons March 2024). Because the icons are vendored this doesn't
   matter day to day, but a future name may need a CORE-drawn stand-in, as `rowDelete` does now.
7. **Guides:** every screenshot in `public/help/img/` changes slightly. A real change needs
   `npm run guides:screenshots` and a line in *What's new*.

## Method and files

- Packs downloaded from npm (Iconify JSON and `@phosphor-icons/core`) into `dl/` as data. No code from them
  was run.
- Comparison sheets:
  - `sheet1.png`: 8 packs × 16 CORE roles, as shipped;
  - `sheet2.png` and `sheet3.png`: brand-wired variants, light and dark;
  - `sheet4.png`: choice between Phosphor glyphs.
- The draft is in `app/` (a copy of CORE without `lms/`):
  - `public/js/icons.js`;
  - `public/js/vendor/phosphor.js` and `phosphor.LICENSE.txt`;
  - the "Icon colour" block at the end of `public/css/styles.css`;
  - the five file-type tables;
  - the one test line.
  The full diff is in `draft.diff`.
- Renders: `renders/<screen>-before.png`, `-after.png`, `-after-390.png` and `-after-dark.png` for 10
  screens. Two servers were started on random ports in 41000–49000 with their own data folders under
  `tmp-data/` and the demo data, then stopped. `renders/specimen-all-icons-after(-dark).png` shows all 123
  names in toolbar, inline, module-tile and file-box form.
- Scripts are in `tools/`:
  - `build_vendor.py` regenerates the vendored file from `phmap.py`;
  - `render.mjs` makes the renders;
  - `specimen.py` builds the specimen pages;
  - `coverage.py` runs the name search.

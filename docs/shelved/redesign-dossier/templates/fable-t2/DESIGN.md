# Template 2: Binder

**Direction.** CORE as a shelf of colour-coded binders. Each module has its own colour, carried by a full-width band with divider tabs for the module's sections; the records a person opens stay as tabs under the top bar, whichever module they belong to. It is the comfortable, legible option for the many people who visit CORE a few times a day: larger type, taller rows, one obvious button.

## References (measured in a browser, 1 December 2026; raw values in `../refs/measurements.json`)
| Reference | What was measured | What was taken |
|---|---|---|
| Odoo 18 demo, demo.odoo.com (Project) | Top navbar 46 px with the app name and its menus inline, no sidebar; a "control panel" row under it; one deep colour per app (`rgb(107,31,21)`, `rgb(62,47,114)`, `rgb(25,58,118)`); controls radius 4–6 | Modules and sections across the top instead of a sidebar; one colour per module; the stage strip on a record |
| GitHub repository header, github.com/microsoft/vscode | Underline tab row 48 px under a 100 px header on `rgb(246,248,250)` | Sections as tabs attached to the header they belong to |
| GitLab, gitlab.com/gitlab-org/gitlab | Page title 30/37.5, weight 600, letter-spacing −0.3 px; radius 8 on controls | Title size 30 px with slight negative tracking; 8 px controls |
| GOV.UK Design System (reached, used for form behaviour only; its look was used by a shelved draft and is not repeated) | Error summary above the form linking to each field | Error summary pattern and "say what to enter" error wording |
| Physical reference: index-tab ring binders | (not measurable) | Divider tabs rounded on top only, the active tab the colour of the page |

Taste Engine `search_brands` refused ("insufficient credits"); references were chosen and measured by hand.

## UX proposal
- **Navigation model.** Three rows, always in the same place: modules (top bar), open records (strip beneath), sections of the current module (divider tabs on the band). No sidebar, so content gets the full width.
- **Open records.** Opening a record adds a tab that stays until closed, across modules. An HR officer can keep an employee, a payroll run and a policy PDF at hand, as in a browser, without CORE opening new windows.
- **Wayfinding by colour.** The band, the primary button, links, focus ring and selection all take the module colour (`--mod`), so a person always knows which binder they are in. Colour is never the only cue: the module name is the band's title.
- **Home.** The band states the day in one sentence ("Three things need you today") with Clock out and File a request; under it, the list of what needs the person, and the modules as a quilt of solid colour blocks, each with one live fact.
- **Lists.** Filters read as a sentence ("Showing *all active* employees in *Engineering* at *any site*"), which also serves as the description of what the list contains. Selecting rows swaps in a bulk bar above the table.
- **Records.** A title band with the record's own tabs (Record, Attendance, Leave, Payslips, Equipment, Documents); details as ruled label and value pairs; history beside them.
- **Forms.** A full page, not a dialog: sections with a numbered index that shows where the errors are, an error summary, a sticky save bar, and a kept draft.
- **Density.** 15 px body, 56 px rows, 40 px controls. Nine employees per screen at 900 px.
- **Keyboard.** Plain tab order top to bottom; the three navigation rows are three labelled `nav` landmarks. A fuller build would add Ctrl 1–9 for open-record tabs.
- **Phone.** Modules move to a bottom bar, the open-record strip scrolls, divider tabs scroll, columns drop, label and value pairs stack, controls are 46–48 px.

## Tokens
Brand: `--brand #5D0013`, `--accent #C28618`. Module colours: `--m-home` and `--m-hr` = brand, `--m-assets #0C5C63`, `--m-desk #1D4C97`, `--m-sales #1F6238`, `--m-projects #56379A`, `--m-docs #74470F`, `--m-chat #3D4860`, `--m-admin #2B2A33` (all near OKLCH lightness 0.40, so they sit together and all carry white text). A page sets `--mod`; `--mod-fill`, `--mod-ink`, `--mod-tint`, `--mod-line` derive from it.
Light: `--bg #FFFFFF`, `--bar #F7F6F9`, `--sunken #F2F1F5`, `--ink #1B1A21`, `--ink-2 #46454F`, `--ink-3 #65646F`, `--line #DEDDE4`, `--line-2 #A5A3AF`. Dark: `--bg #15141A`, `--surface #1D1C24`, `--ink #ECEBF1`, `--ink-3 #9896A3`, `--line #32303B`.
Type: Schibsted Grotesk 400–900 (fallback Segoe UI, Helvetica, Arial). 34 / 30 / 22 / 18 / 15 / 14 px; 800 titles, 700 labels, 400 reading.
Space: 4 px base (4, 8, 12, 16, 20, 28, 36, 48). Radii: 0 band, 3 swatches, 6 tags, 8 controls, 9 9 0 0 divider tabs, 12 containers. Shadow on floating layers only.

## Accessibility
- Contrast (every text node, both themes): none below 4.5:1. White on the module colours 7.3–14.2:1; meta text 5.8:1 on white, 5.2:1 on the strip; status text on its tint 5.5–6.0:1; dark meta 6.3:1.
- A company that picks a light brand colour would break white-on-band text; the build should compute `--on-mod` from the colour's luminance (noted below).
- Status tags carry a shape and a word. The out-of-office grid is a real table with row and column headers; filled versus outlined bars distinguish leave from WFH/OB without colour.
- Focus: 3 px ring in the module's text colour, white on the band.
- Forms: visible labels, `autocomplete` on names, errors that say what to type, summary with `role="alert"`.
- Targets: 40 px desktop, 46–48 px phone, 24 px checkboxes on a phone.
- For the real build: the open-record strip needs roving focus and a "close all"; announce tab open and close.

## Slop audit (Taste Engine `lookup_slop`)
- Side-tab accent border: **confirmed absent.** Module identity uses a small square swatch or a fully filled block, never a stripe on a card edge.
- Color harmony / brightness: **confirmed.** Eight hues at one lightness and similar chroma; no gradients.
- Contrast: **confirmed** by the computed audit.
- Nav alignment: **confirmed.** The band, tabs and content share the 32 px left edge; the nav is three purposeful rows, not logo-left, links-right.
- Reworked after the audit and review: tabular figures removed (Schibsted's tabular punctuation opened gaps in times and amounts); band padding reduced so three navigation rows cost less height; dark-mode maroon swatches given a thin outline.
- By hand: no cream ground, no serif display, no icon boxes with gradients, no KPI tiles, no uppercase labels, radius differs by role.

## Design critique
- First impression: the band's sentence, then the first row of "Needs you". Correct.
- Risk: three navigation rows take 144–270 px before content. Mitigated by reducing the band on list pages to title plus tabs; a build could collapse the band on scroll.
- Risk: the quilt is the loudest thing on Home though it is secondary. It sits in the narrower right column and below the fold on a phone on purpose.
- Fixed: phone employee list clipped its status tag (tags now wrap, avatars drop); step index wrapped "1 to fix"; payslip gross did not add up.

## Applying it to CORE
1. One shared header component with the three rows; modules declare their colour and sections (today's sidebar items map one to one onto divider tabs; long menus such as Projects need an overflow "More" tab).
2. Open-record tabs: a small per-user list (id, title, module, URL) kept in local storage and synced to the server.
3. `--mod` set on `<body>` per module; `--on-mod` computed for custom brand colours.
4. Dialog forms (file a request, new ticket) can stay dialogs at first; the full-page form pattern applies to long forms (employee, project setup, payroll run).
5. Self-host Schibsted Grotesk (OFL); retake guide screenshots; journeys run in both themes.

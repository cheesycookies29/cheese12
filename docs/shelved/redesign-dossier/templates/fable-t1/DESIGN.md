# Template 1: Workbench

**Direction.** A three-pane workbench for the people who live in CORE all day: IT support working a queue, a project manager moving between tasks, HR clearing approvals. The company colour fills one element, the module rail; everything else is neutral so that status colours mean something. A list never leaves the screen when you open one of its records, and every screen can be driven from the keyboard.

## References (measured in a browser, 1 December 2026; raw values in `../refs/measurements.json`)
| Reference | What was measured | What was taken |
|---|---|---|
| OpenProject, community.openproject.org work packages | Header 55 px in a solid brand colour (`rgb(15,65,181)`); menu column 280 px; rows 32–40 px; body 14/24; controls 32 px high, 6 px radius; status as a dot plus a word | The brand colour confined to one structural block; 38 px rows; 32 px / 6 px controls; status = mark + word |
| GitHub issues, github.com/microsoft/vscode/issues | Body 14/21, meta 12/18 in `rgb(89,99,110)`; buttons 32 px, radius 6; sidebar 256 px; two-line rows about 65 px | Two-line row anatomy (title, then key and meta); 12.5 px meta size; quiet grey meta text |
| GitLab work items, gitlab.com/gitlab-org/gitlab/-/issues | Sidebar 240 px, top bar 48 px, breadcrumb row 24 px | 48 px top bar holding the path; 224 px view list |
| Material 3 navigation rail spec, m3.material.io | Rail 88 px wide, icon over label | Icon-over-label rail (76 px here) so modules never need a tooltip |
| Not measurable without an account: Linear, Superhuman | (pattern only, from public documentation) | J/K to move, Ctrl K to jump, key hints printed at the foot of the pane |

The Taste Engine reference search (`search_brands`) refused with "insufficient credits", so references were chosen by hand and measured with Playwright, as its taste-director skill requires of evidence (`refs/measure.mjs`).

## UX proposal
- **Navigation model.** Three fixed levels, left to right: modules (rail), views of the module (second column), then the work. Nothing is hidden behind a hamburger on a desktop.
- **Home is an inbox, not a launcher.** One queue of what needs the person, grouped *Waiting on you / Due this week / For your information*, drawn from every module. The launcher is the rail, which is always there, plus Ctrl K.
- **Moving between records.** Select a row and its record opens in the pane beside the list (home, module, list pages). "Open full page" gives the record the width (record page), and the sibling records stay in a narrow column so J/K still steps through them.
- **Density.** 14 px body, 38 px rows, 32 px controls. Roughly 14 tickets visible at 900 px height with the preview open.
- **Keyboard.** J/K next and previous, Enter open, X select, Ctrl K command palette (records and actions), Esc close. Hints are printed at the foot of the detail pane, so the shortcuts are learnable without a help page.
- **Bulk actions.** Ticking rows raises a dark bar at the bottom of the list with the actions for the selection.
- **Phone.** The rail becomes a five-item bottom bar, the view list a scrolling row of chips, panes stack (list first; a row opens the record as its own screen), tables drop optional columns, dialogs become bottom sheets, controls grow to 40–44 px.

## Tokens
Brand (set per company): `--brand #5D0013`, `--accent #C28618`. Derived with `color-mix`: `--brand-fill`, `--brand-ink`, `--brand-tint`, `--brand-line`, `--rail`, `--accent-ink`, `--accent-tint`.
Light: `--bg #ECEEEB`, `--surface #FFFFFF`, `--side #F5F6F4`, `--sunken #E4E7E3`, `--ink #161A17`, `--ink-2 #434A45`, `--ink-3 #616962`, `--line #D6DAD5`, `--line-2 #A9B1AA`; status `--ok #1B6E45`, `--warn #8A5A00`, `--bad #A8261C`, `--info #1D5A9E` with tints.
Dark: `--bg #0F1110`, `--surface #181B19`, `--side #131614`, `--ink #E8ECE8`, `--ink-2 #B5BDB6`, `--ink-3 #939C95`, `--line #2B302C`; status `#6CC495 / #E3B454 / #F0897E / #82B4EA`.
Type: Archivo variable (width 62–125, weight 400–700), fallback Helvetica Neue, Arial. 28 / 20 / 15 / 14 / 12.5 px; widths 78–82% (column heads, keys, rail), 88–92% (headings), 100% (reading); tabular figures.
Space: 4 px base (4, 8, 12, 16, 20, 24, 32, 48). Radii: 0 panes, 4 tags, 6 controls and rows, 10 floating layers, pill chips. Shadow only on the palette, dialogs and the sticky action bar.

## Accessibility
- Contrast (computed on every text node of every page, light and dark, `shared/audit.mjs`): no text below 4.5:1. Ink 17.6:1, secondary 9.1:1, meta 5.7:1 on white and 5.2:1 on the view list; white on the maroon rail 14.2:1; status text 5.9–7.1:1; dark meta 6.1:1.
- Status never relies on colour: circle, triangle, square, ring or diamond plus a word.
- Focus: 2 px ring in `--brand-ink` with a 2 px gap; white inside the rail.
- Landmarks: one `main`, labelled `nav` and `aside`; skip link; `aria-sort` on the sorted column; errors tied with `aria-describedby`, an error summary with `role="alert"` that links to each field.
- Targets: 32 px on a desktop, 40–44 px and 24 px checkboxes on a phone.
- Motion: colour transitions only, and only without `prefers-reduced-motion`.
- For the real build: trap focus in the dialog and palette and return it on close; make the palette a proper combobox/listbox; announce J/K moves.

## Slop audit (Taste Engine `lookup_slop`)
- Side-tab accent border (the top match on every query): **reworked.** The keyboard-focused table row first carried a 3 px maroon inset stripe on its left edge; it is now a 2 px ring around the whole row. No element has a one-sided coloured border.
- Nav alignment: **confirmed.** The navigation is structural (rail and view list), not a logo-left, links-right bar.
- Margins / grid / section layouts: **confirmed.** Panes are edge to edge and share one set of vertical tracks; no centred "safe box".
- Components: **confirmed.** Radius follows role (see Tokens), not one value everywhere.
- Checked by hand against the brief's list: no gradient, no icon boxes, no KPI tiles, no uppercase labels, no emoji, no hairline-ruled square "ledger" look (controls are rounded, panes are tonal).

## Design critique (design-critique skill)
- First impression: the eye lands on "Waiting on you", which is right. The preview pane makes the second most likely step one click away.
- Fixed: bulk bar hidden behind the phone bottom bar; three-line project names (column widened); pale maroon primary button on dark (now a lighter `--brand-fill`); Archivo's ampersand read as an 8 in "High & urgent" (label reworded); three columns too tight under 1250 px (sibling column drops).
- Open: an inbox home assumes modules publish "needs you" items; new users lose the tile launcher (the rail's labels are the mitigation).

## Applying it to CORE
1. Replace the per-page top bar and side menu with one shell (rail + view list + top bar) in the shared layout; each module registers its views.
2. A "needs you" feed endpoint that merges approvals, assigned and overdue tasks, returned requests, tickets with replies, unconfirmed equipment and payslips.
3. A preview route for each record type (`?preview=1` partial) so lists can show a record beside themselves.
4. Keyboard layer and command palette (search already exists per module; it needs one cross-module endpoint).
5. Tokens map onto today's `--brand` / `--accent`; self-host Archivo (OFL) as CORE does with its current font. Then every guide screenshot and the journeys run, as the repository rules require.

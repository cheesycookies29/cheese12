# Template 3: Daybook

**Direction.** CORE organised by the day instead of by module. Most employees open CORE to clock in, file leave, check a payslip or see what is due, often on a phone, and should not need to know which module owns those things. Home is a timeline of today; the menu lists tasks first and modules second; records and forms open in a sheet beside what you were looking at. Type is large and drawn for legibility.

## References (measured in a browser, 1 December 2026; raw values in `../refs/measurements.json`)
| Reference | What was measured | What was taken |
|---|---|---|
| Wise Design, wise.design | A single solid ground (`rgb(159,232,112)`) with ink of the same hue, much darker (`rgb(22,51,0)`); no gradient; pill radius on actions | The "now" slab: one solid block in the company's accent with ink derived from that same colour |
| Material 3 navigation bar and rail specs, m3.material.io | Bar items with a pill-shaped active indicator behind the icon; 16 px body, 12 px labels; radii 16 / 24 / 32 by component size | Bottom bar with a pill indicator; radius that grows with the size of the thing (12, 16, 20, 24–28) |
| Braille Institute, Atkinson Hyperlegible Next (Google Fonts specimen) | Letterforms that separate 1 / l / I and 0 / O | The typeface, for asset tags, employee numbers and amounts read on a phone |
| OpenProject and GitHub (see Template 1) | 14 px body, 32 px controls | Deliberately *not* taken: this template goes to 16 px and 44 px for touch |
| Pattern references not measurable without an account: Things 3 "Today", Gusto employee home, phone calendars' agenda view | (pattern only) | The day as one vertical list with a marker for the present; a side sheet for the item in hand |

Taste Engine `search_brands` refused ("insufficient credits"); references were chosen and measured by hand.

## UX proposal
- **Information architecture.** The menu starts with what an employee does: Today, Requests, Tasks, Time and pay, Equipment, Help from IT. Modules follow under their own heading for the people who work in them (HR, Sales & CRM, IT Assets, Service Desk). The same record is reachable both ways.
- **Home is today.** A gold slab holds the clock, the clock-in state and the two commonest actions. Under it one timeline: what happened (clocked in), a line for now, then what is waiting, then the next seven days. Only entries that need an action get a surface and a button; the rest are plain text on the line.
- **Modules open on an agenda too.** Sales & CRM opens on today's bid opening and follow-ups, with the pipeline as one proportional bar beside it, instead of a row of totals.
- **Moving between records.** A record opens in a sheet at the right; the list stays visible, so closing the sheet returns you to where you were. On a phone the sheet is the whole screen with its actions pinned above the bottom bar.
- **Forms.** In the same sheet. The form shows consequences as you fill it (each day, with or without pay, who it goes to) and errors beside the thing that is wrong, with a summary on top.
- **Density.** Low on purpose: 16 px body, 64 px rows, 44–48 px controls. Staff who need density switch to Workbench-style lists inside their module.
- **Keyboard.** Tab order follows the reading order; the sheet is a labelled region with Close first. A build would add Esc to close and N to file a request.
- **Phone.** Bottom bar with Today, Requests, Tasks and Everything. Clocking in is one screen with one decision: the geofence map, the status in words, and a 60 px button that says what will be recorded.

## Tokens
Brand: `--brand #5D0013` (primary action, current menu item), `--accent #C28618` (the "now" colour). Derived: `--brand-fill`, `--brand-ink`, `--brand-tint`, `--now`, `--on-now`, `--now-soft`, `--now-ink`.
Light: `--bg #EFF1F4`, `--surface #FFFFFF`, `--sunken #E3E6EB`, `--ink #13151A`, `--ink-2 #414651`, `--ink-3 #5E6471`, `--line #D5D9E0`, `--line-2 #9BA2AF`. Dark: `--bg #0D0F13`, `--surface #171A20`, `--ink #ECEEF2`, `--ink-3 #939AA7`, `--line #2C313A`. Status as in the other templates, tuned per theme.
Type: Atkinson Hyperlegible Next 400–800 (fallback Atkinson Hyperlegible, Verdana). 64 clock / 32 / 20 / 16 / 15 px; nothing below 14 px.
Space: 4 px base (4, 8, 12, 16, 20, 28, 40, 56). Radii by size: 10–12 controls, 16 timeline entry, 20 panel and table, 24 slab, 28 sheet, pill filters. Shadow on the sheet edge and the floating action bar only.

## Accessibility
- Contrast (every text node, both themes): none below 4.5:1. Ink 16.1:1 on the page grey; meta 5.2:1 on grey and 5.9:1 on white; dark ink on the gold slab 5.9:1; white on maroon 14.2:1; dark meta 6.2–6.8:1.
- A company's accent must stay mid-tone for the slab; `--on-now` is mixed from the accent toward black and should switch to white for dark accents (build note).
- Touch targets 44 px or more (36 px for the small in-row buttons, which have 44 px of row around them); checkboxes 24 px.
- Status has a shape and a word; the timeline is an ordered list; "now" is a labelled list item, not only a coloured line.
- Focus: 3 px ring in the text colour, which shows on white, grey, gold and maroon.
- The map is an image with a text alternative, and the same fact is written beside it ("Inside the clock-in area, about 40 m from the Makati office").
- For the real build: move focus into the sheet on open and back on close; when the sheet covers the list on narrow screens, mark the list inert (the prototype does this for the form).

## Slop audit (Taste Engine `lookup_slop`)
- Side-tab accent border: **confirmed absent.** The timeline's line is neutral and separate from the entries.
- Identical rounded cards (Components, Section layouts): **reworked.** The right-hand column on Home was three white rounded cards; it is now plain text sections under a rule, so white surfaces are kept for timeline entries that need an action, panels inside the sheet and tables.
- Brightness: **confirmed.** One saturated block (the slab), one dark brand colour, the rest neutral.
- Above the fold: **confirmed.** The slab leaves the first timeline entries in view at 900 px, and the timeline reads as its continuation.
- By hand: no gradient, no hero greeting with a decorative mark (the present home's hero), no KPI tiles (leave and pay are label and value lines), no uppercase labels, no emoji.

## Design critique
- First impression: the clock, then "Revise" on the returned leave. Correct for an employee.
- Risk: long-time users look for module names first. The Modules group keeps them, and the modules open as before.
- Risk: the slab is loud on a day with nothing to do; the empty state ("Nothing needs you today") is designed in `system.html`.
- Fixed: truncated search placeholder; side column cards (above); 22 px checkboxes raised to 24 px.
- Open: timelines need a time for every entry; items without one are labelled "Today" or "Overdue", which works for a dozen entries but needs grouping beyond that.

## Applying it to CORE
1. A "my day" endpoint: attendance events, requests and their decisions, tasks due, tickets, equipment to confirm, payday and holidays, each with a time or a date.
2. A second, task-first menu definition per account type alongside the module menus (employee and event staff get this template's menu by default; staff roles keep module entries).
3. A sheet container that loads any record or form route; deep links keep working as full pages.
4. Tokens map onto `--brand` / `--accent`; self-host Atkinson Hyperlegible Next (OFL).
5. Guides, screenshots and the journeys run, as for any visible change.

# Template 5: Routing

*Opus draft, 2 December 2026. Static prototype with example data; not wired to CORE. Pages are generated from `src/` with `node ../refs/tools/build.mjs t5`.*

## Direction

Almost everything in CORE is a piece of paper moving from one person to the next: a leave or remote-work request (employee, immediate supervisor, HR, posted to the DTR), an IT ticket (logged, triaged, in progress, waiting on the requester, resolved), a public bid (go or no-go, documents, technical review, pricing approval, submitted, awarded), a memo in document circulation, a timesheet, a payroll run. CORE already calls this an **approval route**, with **levels**, **remarks** and **Return**. Philippine offices know it as the **routing slip** clipped to a folder.

Routing makes the route the navigation. The first question in any office is *where is it, and whose turn is it?* So the top bar is not a module menu but **where work is relative to you**: *Map*, *At your stop*, *Sent by you*, *Filed*. Under it, the **route lines** (Leave and requests, Timesheets, Public bids, IT requests, Equipment, Document circulation, Payroll run, Event invitations) work like a transit map's legend. Home is **the map**: each route you are on, drawn as a line with its stops, the count waiting at each stop, a warning where something has sat too long, and your stops ringed. A record carries its **routing slip**: every stop it passed, who held it, when, and what they wrote.

Typographically it takes **anthropic.com's research-article role split**: bold sans headings and a sans interface, and a serif reserved for **reading**: the reasons people give, the remarks approvers write, the rules of a route. That split suits a routing system: data and actions are scanned, but a remark is read, and the serif marks the difference between what the system says and what a person said.

How it differs from the six existing templates: none of them navigates by **process position**. Switchboard and Workbench gather work into one queue; Routing shows the whole line, so a person sees what is coming to them and where their own requests are, and a manager sees where work piles up. Binder puts modules across the top; Routing puts positions across the top and routes under them. Daybook orders by time, Plaza by plain-words places, Folio and Dossier by records. There is no sidebar at all, which gives route diagrams and tables the full width.

## References

| Reference | What was taken | Where it shows |
|---|---|---|
| anthropic.com research article (measured; `../refs/anthropic-type.json`) | The type system only: sans 700 headings at 32.55 / 26.12 / 21.37 / 16.37, serif body 16.69/25.53 in a 625 px column, interface 14.69/22.03, meta 13/20.02 at +1%, labels 11/16.5 at +1.8% | Every page; table in `system.html` |
| The Philippine routing slip and the Document Tracking Systems of DepEd and LGUs | A slip that travels with the paper and collects each office's action, date and remarks | The routing slip on `record.html`, the route preview on `form.html` |
| Harry Beck's London Underground diagram (1933) and transit maps generally | Lines of one colour, stops evenly spaced regardless of real distance, interchange rings, a legend of lines | The map on `home.html`, route lines under the top bar, the ring for your stop |
| Parcel tracking (LBC, J&T Express) | A shipment's past stops filled, the current one marked, the next ones hollow | The mini route in every row |
| CORE's own approval flow (`hr-approval-flow.jpg`, `employee-request-detail.jpg`, `docs/guides/approver.md`) | Levels, sequential or parallel, remarks required to return or reject, *the route is fixed when the request is filed* | Labels, rules and copy throughout |

## The type: measured, then matched

The Anthropic faces are proprietary; the browser rendered them only to measure them. Nothing was downloaded, copied or referenced. Method and values are in `../refs/anthropic-type.json`.

**Measured on anthropic.com at 1440 px:** article h1 sans 700, 32.55/37.11; h2 sans 700, 26.12/31.34; h3 sans 700, 21.37/26.72; card titles 16.37/21.28; home hero sans 600, 40.78/50.98, −0.41 px; article body **serif 400, 16.69/25.53, 625 px column**; card text sans 14.69/22.03; nav and dates sans 13/20.02, +0.13 px; small index labels mono 11/16.5, +0.198 px. The scale steps by about 1.25 from a fluid 16.69 px base; this template keeps those values to two decimals.

**Chosen pair (a second, distinct candidate pair; Template 4 took the closest text pair):**

| Role | Open face | How close | Where it differs |
|---|---|---|---|
| Headings, interface, data | **Hanken Grotesk**, text at 480, headings 760, display 720 | Second on the combined score for Anthropic Sans 400. At 500: x-height −2.9%, width −0.9%, stem +3%, stroke contrast 1.15 vs 1.15 (exact); per-glyph advance 8.6% off, correlation 0.953 | Cap height 6.7% lower and a slightly smaller x-height, so it sets a hair tighter, which suits dense tables. More grotesque `G`, `R` and `t` than Anthropic Sans's softer shapes. Has the peso sign, drawn with a single bar (a common Philippine variant; Inter's two-bar sign could be layered in as Template 4 does if Finance prefers the formal form) |
| Reading: remarks, reasons, route rules | **Hedvig Letters Serif** (optical size 12 to 24), 400 | Third on the combined score for Anthropic Serif 400 (after Gelasio and PT Serif). Width +0.1%, x-height +2.0%, stem −2%, advance correlation 0.974 | Higher stroke contrast (2.35 vs 2.05), so it is a little crisper and more bookish; one weight only, which is all the reading role needs (anthropic.com sets its article body at 400). **No peso sign**: amounts inside reading text are set in the sans (`.amt`), and the serif stack falls back to Hanken |
| Mono | none | Spline Sans Mono was closest to Anthropic Mono (x-height +1.9%, same 0.6 em advance) | Not used: a mono for small labels is a known generated-UI tell; the 11 px labels are set in the sans with anthropic.com's +1.8% tracking |

Instrument Sans measured closer to Anthropic Sans at 600 (stem −4%), but Switchboard already uses it. Weights were re-mapped by stem width: Anthropic Sans 400 ≈ Hanken 480, 600 ≈ Hanken 720, 700 ≈ Hanken 760.

## UI proposal

- **Top bar, two rows:** the CORE mark, then *Map / At your stop (count) / Sent by you (count) / Filed*, search across all routes (Ctrl K), *Start*, notifications, you. Second row: the route lines as a legend, each with its colour and name; *Modules* at the end for people who think in modules.
- **The route component in three sizes:** the full line (map and route pages: count above, stop below, holder and usual time under it), the **mini route** in rows (past stops filled, current ringed, next hollow), and the vertical **routing slip** on records (each stop with who, when and remarks).
- **Your stop** is always a heavier ink ring with a dot, never a route colour, so it reads the same on every line and in both themes.
- **Colour:** white ground, cool greys, brand maroon for primary actions and the current position tab; gold only in the mark. Route colours are a separate categorical set (crimson, slate, amber, teal, blue, violet, green), each 5:1 or more on both grounds, always beside the route's name.
- **Shape:** 3 to 6 px radii on everything rectangular, so the round stops are the only round things on the page.

## UX proposal

- **Navigation model:** position first (map, your stop, sent, filed), then route, then stop, then item. Breadcrumbs read *Map › Public bids › Technical review › BID-0118*. Stops on a route page or list are filters: pressing *Triaged* and *In progress* lists what is there.
- **Information architecture:** every module that has a hand-off is described as a route with stops and holders; modules with no hand-off (Chat, PDF Studio, Documents) stay under *Modules*. A route page shows its rules in plain language (serif), set by its owner, and says that changes apply to items started afterwards, matching CORE's *the route is fixed when the request is filed*.
- **Home is the map:** for Maria, five routes with her stops ringed and eight items waiting; *Technical review: you, 3 days here* is flagged because the usual time is one day. Under the map, *At your stops* (oldest first, each with the sender's own words) and *Sent by you* (where her own requests are now).
- **Deciding at a stop:** the record leads with *Your stop: technical review*, the rule for that stop, a remarks box (required to return), and three actions named for where the item goes next: *Pass to pricing approval*, *Return to Documents*, *Hand to someone else*.
- **Starting something shows its route first:** the form for a remote-work request shows who it will go to, in order, before it is sent, and the remaining remote-work allowance as a bar; the send button names the first person (*Send to Maria Santos*).
- **Phone:** *8 at your stops* with route filters as chips; deciding a leave request shows the employee's words, the balance after, the slip, remarks, then Approve, Return, Reject at thumb height.
- **Journey checked (bid owner chases a stalled bid):** map shows the amber warning at Technical review → route page shows it has sat 3 days against a usual 1 and who holds it → record slip shows it was returned once with a remark and passed again. Friction found: the first draft hid *who holds it* on the map; the route page now names the holder under each stop.

## Tokens

| Token | Light | Dark |
|---|---|---|
| `--brand` (replaceable) | #5D0013 (white on it 14.2:1) | button fill #8F1D38 (8.8:1) |
| `--brand-gold` (replaceable) | #C28618, mark only | same |
| `--you` (your stop ring) | #16181D | #E9EBEE |
| `--bg` / `--panel` | #FFFFFF / #F5F6F7 | #17191D / #1E2126 |
| `--ink` / `--ink-2` / `--ink-3` | #16181D (17.8:1) / #4A505C (8.1:1) / #5F6673 (5.8:1) | #E9EBEE (14.7:1) / #AEB4BE (8.4:1) / #959CA8 (6.4:1) |
| `--ctl` field borders | #7E8591 (3.7:1) | #858D9B (4.9:1) |
| Route lines | #A0213F, #5B6470, #9A6400, #00707A, #3F5BA9, #6E4AA6, #2F7D32 (5.0 to 7.5:1) | #F07B95, #A9B1BC, #E9B04D, #4FC7CF, #8FA8F0, #B79BEA, #7BCB7E (6.7 to 9.0:1) |
| Type | 11, 13, 14.69, 16.37, 16.69 (serif), 21.37, 26.12, 32.55, 40.78 | |
| Space | 4, 8, 12, 16, 24, 32, 48, 64 | |
| Radius | 3 mark, 4 controls, 6 panels, round for stops only | |
| Elevation | e1 decision panel, e2 menus and phone frames | |

## Accessibility

- Automated pass (`../refs/tools/a11y.mjs`, every page, light and dark): no text below 4.5:1 (3:1 for large), no unnamed control.
- Routes are ordered lists of stops; each stop is a link or a toggle button (`aria-pressed`) with its name and count as text. Mini routes get `role="img"` and a label such as *Stop 2 of 4, yours*. Route colour is never the only cue: the name is always next to it, and your stop is a different shape.
- Focus: 2 px maroon outline (gold in dark) on every control; skip link on desktop pages.
- Targets: every control at least 24 px at 390 px; phone actions 48 px; inline links in sentences are exempt. No sideways scroll at 390 px; at 720 px (200% zoom) nothing scrolls sideways; long routes scroll inside their own row on narrow screens.
- Errors: a summary with links, the field named, the fix stated (*That is 3 days, and you have 2 remote-work days left in December. End on Tue 16 Dec, or ask Maria before you file*).
- Known gap: the stop-filter row on the IT list is a group of toggle buttons; a build should announce the resulting count in a live region.

## Slop audit (Taste Engine `lookup_slop`)

| Choice checked | Flag | Verdict |
|---|---|---|
| Transit-map route diagram, coloured lines, heavier ring for your stop | Colour blindness (meaning by hue) | **Reworked:** your stop was first a maroon ring, too close to the crimson Leave line and, in dark mode, identical to it; it is now an ink ring with a dot, distinct by shape and in both themes. Every line keeps its name beside it: confirmed |
| Seven-colour categorical palette for routes | Colour harmony, colour blindness | **Confirmed with care:** crimson and green never carry meaning alone; all seven pass 5:1 on both grounds |
| Error summary panel | Side-tab accent (4 px left border) | **Reworked:** a full 1 px border and radius |
| Serif only for remarks, bold grotesque headings, square controls, tinted tags | Side-tab accent, title/body/CTA stack, component consistency | **Confirmed:** no side stripes; one radius family by size. The page heads do follow title, lead, actions: kept deliberately, because predictability matters more than surprise in a tool used all day |
| Brief's clusters (cream + serif + terracotta, acid pop, broadsheet, gradients, emoji, centred, one radius, accent bars, KPI tiles) | | None used. Counts on the map are numbers at stops, not KPI tiles |

## Critique (design-critique skill, on the renders in `shots/`)

- **First impression:** the map is the memorable thing and reads as *where things are* at a glance; the ringed stops pull the eye to your own work, which is the right first read.
- **Works:** one component in three sizes makes the whole product legible; actions are named for where the item goes; the serif makes people's words stand out from the system's.
- **Moderate:** stops are evenly spaced per route, so stops on different routes do not line up in columns; a manager comparing routes may want a compact table view of the map (counts per stop) as an alternative. Eight route lines in the second row is the limit; more routes need grouping.
- **Minor:** when two adjacent stops are pressed on the IT list, the line passes behind both highlights and looks broken between them; a build could tint the segment between pressed stops.

## Pages

`home.html` the map for Maria Santos. `module.html` the Public bids route with stop holders, usual times and the bids on it. `list.html` IT requests with the route as a filter, search, chips, sort, three selected and bulk actions named for the next stop. `record.html` BID-0118, the Valenzuela e-permit bid, with its routing slip and the technical review decision. `form.html` Start a request (remote work), with two errors, the route preview and the allowance. `mobile.html` your stops and a leave decision at 390 px. `system.html` tokens, type with the measured values, the route components. Renders in `shots/`.

## What applying it to CORE would take

1. **A route model:** CORE already has approval flows for leave and requests; generalise them into `route` (stops in order, holder rule per stop, usual time, sequential or parallel) and `route_event` (item, stop, actor, action, remarks, time). Tickets, bids, document circulation, timesheets and payroll runs already have statuses that map onto stops.
2. **One endpoint per view:** the map (counts per stop for routes the user is on), *At your stop* (items where the user is the holder), *Sent by you*, and the slip for any item from its events.
3. **Usual time per stop** from the median of past `route_event` durations, to flag stalls without anyone configuring thresholds.
4. **Keep the modules:** module pages stay under *Modules*; routes are a second way in, so the change can ship route by route, starting with Leave and requests.
5. **Type:** load Hanken Grotesk and Hedvig Letters Serif from Google Fonts or self-host them (both SIL Open Font License); swap `--brand` and `--brand-gold` if the brand changes. Update the user guides in `docs/guides` and retake `public/help/img` screenshots.

# Plaza: CORE for everyone, in plain words

## Direction

Most of CORE's users are not back-office staff. They are engineers, sales people and event staff who open CORE to clock in, ask for leave, check a payslip or chase IT, often on a phone. Plaza designs for them first. **Home is a plaza**: a greeting, the time and a Clock in button on a brand-coloured plane, the three things that need you today in full sentences, and then **your places**, each a solid colour plane with a plain-language status ("1 ticket of yours is open, and IT is waiting on you"). Modules are renamed by what people do there (Time and leave, IT help, My equipment) with the formal module name kept underneath. Forms are written the way people talk: "I'm taking *sick leave* from *Tue 1 Dec* to *Fri 4 Dec*." Type is big and hyperlegible, every target is 44 px or more, and the colour carries identity instead of decoration.

## References (measured in a browser on 1 December 2026; Taste Engine search was refused for lack of credits)

| Source | Measured | Taken |
|---|---|---|
| Monzo (monzo.com) | Display 800 at 39 to 61 px, text 16 px / 22.4; navy ink #091723; mint ground #F2F8F3; radii 4, 8, 16, 32 px and 500 px pills; buttons 16 px / 600 | The **voice** (short, friendly, plain sentences), the **heavy display face against a quiet text face**, the pale green-grey ground with navy ink, **pill buttons**, and big radii reserved for big surfaces |
| Microsoft Fluent 2, Typography (fluent2.microsoft.design) and the Metro lineage it grew from | Type ramp from 10 to 68 px, 600 for titles; radii 2, 4, 6, 8 px | The **flat colour plane** per destination (Metro's live-tile idea, without the tiles' grid rigidity) and a strict type ramp where size, not decoration, makes hierarchy |
| GCash (gcash.com), a Philippine everyday app | Rounded sans 13.75 to 52 px; blue planes #002CB8 and #0057E4; radii 12 to 100 px | The **launcher of services** that Filipino phone users already know, and the bottom navigation pattern for one-handed use |
| Braille Institute, Atkinson Hyperlegible Next | Distinct 0/O, 1/l/I, open counters | The text face, for employee numbers, amounts and times |

Not repeated: the shelved ledger and register. Avoided: cream with serif and terracotta, gradient hero, KPI tiles, gradient icon boxes, all-caps labels.

## Tokens

- **Colour (light / dark):** ground #EFF3EE / #0F1513, surface #FFFFFF / #18201C, surface-2 #F7F9F6 / #1F2924, line #D5DDD6 / #2E3A34, field-line #76847B / #718579, ink #13212E / #EEF3EF, ink-2 #334252 / #C8D2CC, muted #52606C / #A2B0A9.
- **Planes:** brand (`--brand`, #5D0013), accent (`--accent`, #C28618, with ink text), plus four fixed companions chosen to sit with any brand: navy #1E3550, teal #0D524E, white (dark #233029), mint #D3E6DA (dark #23392D).
- **States:** ok #1D6B3F on #DDF2E4, warn #7E4E00 on #FBEFD3, bad #A8261B on #FBE3DF, info #1C4F96 on #E0EBFA (dark pairs in `style.css`). Chips pair the word with a shape: dot, diamond, square, ring.
- **Type:** Gabarito 800 / 700 (display: 64, 44, 30, 22) and Atkinson Hyperlegible Next 400 / 700 (18, 16, 14). Fallbacks: Trebuchet MS / Segoe UI / system-ui.
- **Space:** 4 px base; sections 48 to 56 px apart; buttons 48 px tall, small buttons 36 px, phone targets 44 to 56 px.
- **Radius by size:** 28 plane, 20 card, 12 field, 10 chip, pill buttons and tabs.
- **Elevation:** flat surfaces with a 1 px line; only the bulk-action bar and the phone tab bar lift.
- **Focus:** a two-tone ring (3 px ink outline plus a 2 px white halo; reversed in dark) that shows on white, on the ground and on every plane colour.

## UX proposal

- **Navigation model:** hub and spoke. Home lists places; inside a place, its pages are pill tabs in the top bar and a place switcher sits beside the logo. No sidebar. On phones: four floating tabs (Home, Places, Updates, Me).
- **Information architecture:** places are named by task (Time and leave, IT help, My equipment, People and pay for HR), formal module names stay as a subtitle so guides and admins still match. Self-service pages come first; staff views (People, Payroll) are separate places that only their roles see.
- **Moving between records:** lists link names to the record; the record has a Back link to the list it came from and tabs for its parts (Attendance, Leave, Pay, Equipment, Documents).
- **Density:** comfortable (56 px rows, 16 px text). HR still gets filters with counts, sort, bulk select and a sticky bulk bar.
- **Forms:** sentence-shaped where the request is a sentence (leave, work from home, official business); a day-by-day breakdown shows pay status; "Who decides" names the approvers and what they see.
- **Keyboard:** standard tab order, skip link, visible ring, radio groups for day parts; no custom shortcut layer (this direction optimises for occasional users).
- **Mobile (390 px):** the same page, stacked: clock plane, to-dos, places as a 2 x 2 grid of planes; the request form keeps the sentence and pins its primary button at the bottom.
- **Journey checked (employee files leave on a phone):** Home, then Time and leave, then Ask for time off, then the sentence, then Send. Friction found and handled: rest days and holidays in the range (the form says which and why), filing notice rules (an info note), certificate rules (an error with the reason), clashes with other requests (an error on the day itself, with two ways out).

## Pages

`home.html` Home for Juan Dela Cruz. `module.html` Time and leave: the pay period as 15 day cells, last period's attendance, requests, leave balances and the payslip. `list.html` People for HR (Rosario Mendoza) with search, filter chips with counts, sort, select-all, bulk bar. `record.html` Juan's employee record with masked government numbers, history and equipment. `form.html` Ask for time off with two errors (a day that clashes with a pending official business request, and a missing medical certificate). `mobile.html` Home and the leave request at 390 px. `system.html` the design system in both themes.

## Accessibility

- Every text node checked in both themes: none below 4.5:1. Key pairs: ink on ground 14.6 / 16.4, muted on ground 5.8, white on brand 14.2, on navy 12.5, on teal 9.0, ink on the gold plane 5.2. Field borders 3.9:1 on white, 3.5:1 on the ground, 4.2:1 in dark.
- Atkinson Hyperlegible Next keeps 0 and O, 1 and l apart, which matters in employee numbers and amounts.
- The error summary is focused on load, links to the controls, and each error sits next to its field with `aria-invalid` and `aria-describedby`.
- Sentence fields have visually hidden labels ("Kind of time off", "First day", "Last day"); an invalid sentence field gets a wavy red underline and a text error, not colour alone.
- Tables keep `<th scope>`, `aria-sort` on the sorted header and a caption; on phones rows restack without sideways scroll.
- Targets: 44 px minimum everywhere a phone user taps; 48 px buttons.

## Slop audit (Taste Engine `lookup_slop`, after composing)

| Check | Verdict |
|---|---|
| Colour-plane launcher, heavy display face, pills, big clock | Contrast flagged as a risk on coloured planes: **confirmed** after measuring (lowest is ink on gold 5.2:1). Side-tab accent: none used. *Title, Body, CTA* stack: the clock plane follows time, note, action because that is the task order; kept on purpose. |
| To-do rows with tinted icon boxes | Too close to the "icon box" tell. **Reworked**: each to-do now names its place with a small colour key and the place name, which says more than an icon did. |
| Sentence-shaped form, error summary | Confirmed as concept-driven ("great" tier of the form dimensions): the form's structure follows how the request is spoken. |

## Critique (design-critique skill) and what changed

- First read: the greeting and the clock plane, then the to-dos. Right for a self-service home.
- Fixed: the top bar had a pink cast from mixing the ground with transparent in OKLCH (now sRGB); the content column now aligns with the top bar at 1440; plane names no longer break mid-name; the sentence form's date fields now size to their text; a "back on" date in the phone flow was wrong and is corrected; two dates that fell on weekends were corrected (vacation now 21 to 23 December, timesheet week 23 to 29 November).
- Open: the place switcher repeats the tabs on Home; a real build would show recent places there instead.

## Applying it to CORE

1. Tokens into `public/css/styles.css` (ground, surface, ink, planes from `--brand` and `--accent`), fonts self-hosted under `public/fonts` like the existing ones.
2. Replace the launcher (`public/js/views/launcher.js`) with the plaza: clock plane from `self.js`/`time.js`, to-dos from approvals, Service Desk and Document circulation, places from `modules.js` with a per-module "status sentence" function.
3. Shell: swap the module sidebar in `app.js` for the top bar with pill tabs per module (the routes already list each module's pages); the phone drawer becomes the floating tab bar.
4. Rename user-facing places (Time and leave, IT help, My equipment) in labels only; keep module ids and admin names.
5. Leave form (`requests.js`/`leave.js`): render the sentence form over the same fields and validations it has today. Then guides and screenshots for every changed screen.

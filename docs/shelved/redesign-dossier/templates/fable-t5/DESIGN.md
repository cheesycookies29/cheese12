# Template 5: Dossier

**Direction.** CORE arranged by who and what the work is about. Today, to learn everything about one employee, a supervisor opens HR for her leave, IT Assets for her laptop, the Service Desk for her tickets and Projects for her tasks. Dossier gives each **person, client, piece of equipment and project one file** that gathers what every module knows about it, each section labelled with the module it comes from and limited to what the reader may see. The side column does not list modules: it lists **the people and things you look after**, with a gold diamond on the ones that need you. Home is "what changed around you", grouped under who or what it is about.

## References
| Reference | What was measured or observed | What was taken |
|---|---|---|
| anthropic.com and claude.com (measured 2 Dec 2026, `../refs/anthropic-type.json`) | Serif for display and page headings only (400 to 500, leading 1.0 to 1.25); sans for body (400, 1.5 to 1.6), navigation, buttons and small text (+0.01 em at 12 to 13 px); scale near a major third; 72 to 98 characters per line in a 640 to 660 px column | **The typographic system only.** Also the reading measure: a file's centre column is 560 to 720 px. No colours, logo, layout or names. |
| CORE itself (`public/help/img/*.jpg`, `docs/guides/hr.md`, `it-assets.md`, `service-desk.md`) | "My HR record", "My assets", "My tickets" exist per person but in three modules; assets have a holder and history; tickets have a requester | The sections of a person's file and their labels; the permission rules (government numbers and pay stay with HR and Payroll) |
| The 201 file (Philippine HR practice; physical) | One folder per employee holding everything about them | The idea of the file, extended to clients, equipment and projects |
| Messaging apps' contact list and a library catalogue's facets (patterns; not measured) | A side list of the people you deal with; filters as counted checkboxes beside results | The pinned side column; the People directory with facets, letter groups and removable filter chips |
| Highlighter on paper (physical) | A marked line means "this one" | The gold underline on lines that are yours to act on |

Taste Engine `search_brands` was not used (it has refused for lack of credits); `lookup_slop` was used for the audit below.

## Type: measurements and chosen faces
Anthropic's faces are proprietary and are **not used, downloaded or referenced**. They and 284 Google Fonts families were measured with the same functions (`../refs/`).

| Per 1 em, weight 400 | Reference sans | **DM Sans** | Reference serif | **Domine** |
|---|---|---|---|---|
| x-height | 0.510 | 0.505 (-1%) | 0.510 | 0.540 (+5.9%) |
| Cap height | 0.750 | 0.700 (-6.7%) | 0.750 | 0.720 (-4%) |
| Average lowercase width | 0.531 | 0.520 (-2.2%) | 0.542 | 0.555 (+2.4%) |
| Average character width, running text | 0.471 | 0.475 (+0.8%) | 0.467 | 0.495 (+6.2%) |
| Stem | 0.0925 | 0.085 (-8%) | 0.0975 | 0.0975 (same) |
| Stroke contrast | 1.19 | 1.21 | 2.05 | 2.05 (same) |
| Aperture of c | 0.377 | 0.366 | 0.490 | 0.495 |
| g | double-storey | double-storey | double-storey | double-storey |

- **DM Sans** (OFL) ranks **first of 125** sans in the combined score (metrics, per-glyph widths, shape, construction). It is also **the face CORE ships today**, so on the sans side this template costs nothing to adopt: what CORE lacks from the reference system is the serif partner, the scale and the tracking, not the sans. **Where it differs:** round dots where the reference has square ones, capitals about 10% narrower and 7% shorter, figures 11% wider.
- **Domine** (OFL) ranks third of 128 serifs and matches the reference serif's stroke contrast, stem and aperture almost exactly, so headings have the same colour on the page. **Where it differs:** x-height 6% taller, descenders 25% shorter and it sets 6% wider, so it is sturdier and less bookish. Because of the taller x-height the serif is never mixed into a line of sans; it is used for names and section titles only.
- This is a different pair from Template 4 on purpose: Template 4 takes the closest **proportions** (Instrument Sans and Literata, shared x-height), Template 5 the closest **construction and colour** (DM Sans and Domine). Seeing both lets the choice be made by eye.
- **Noto Sans Mono** (closest mono, distance 1.75) appears only on `system.html`.

**Scale used:** 12, 13, 15 body, 20, 25, 32, 40. Body 15/1.6; small 13/1.54 +0.01 em; Domine 500 at 1.15 to 1.25 for names and sections; DM Sans 600 for item titles. No uppercase labels.

## Tokens
- **Brand (replaceable):** `--brand` #5D0013 for the primary button, links, focus and your own mark; `--accent` #C28618 as the highlighter and the needs-you diamond.
- **Light / dark:** page #FFFFFF / #131516, side #F2F4F5 / #1A1D1F, sunken #E8EBED / #24282B, line #D9DDE0 / #2D3235, control border #80878C / #6C747A, ink #17191B / #ECEEEF, ink-2 #3F4549 / #C2C8CB, ink-3 #5C6367 / #9BA3A7. A white page with cool grey neutrals; no paper tone.
- **Status:** ok #1C6B48 / #6FC79A, warn #855600 / #E2B255, bad #A8261C / #F28D82, info #24588F / #86B6EA, each with a tint, a shape and a word.
- **Kind marks:** circle = person, square = client, clipped tag = equipment, hexagon = project; your own mark is in the brand colour.
- **Space** 4, 8, 12, 16, 20, 28, 36, 48. **Radius** 3 tags, 6 controls, 10 callouts, pill for filter chips. **Elevation:** none on the page; one shadow for menus. Sections are divided by space, a solid rule between sections and a dashed rule between rows.

## UX proposal
- **Information architecture: subjects, not modules.** Five kinds (People, Clients, Equipment, Projects, Documents). Modules remain as the *source* named beside each section ("from IT Assets") and as an alternative arrangement where a queue is the job ("Pipeline", "Bids" on Clients).
- **Navigation model.** Level one is the side column: kinds, then Pinned, then Opened lately. Level two is the file's own contents list, which follows the scroll. Search ("Find anyone or anything", `/`) reaches any file.
- **Home: "around you".** Changes since yesterday under the subject they concern; your lines are highlighted and carry their action. "Your own file" sits beside it as plain facts (leave left, timesheet, payslip date), not tiles.
- **Kind page (Clients).** Each client with everything open under it across Sales, Projects and the Service Desk, and the open value.
- **List (People).** A directory: facets with counts, removable chips, sort, letter groups, selection with bulk actions, today's attendance as a status.
- **Record.** One long file: Needs you first, then Details, Time and leave, Equipment, Tickets, Projects, Documents, Pay (shown as locked, with who can see it), History across modules. The margin lists connected files.
- **Form.** Adding a person fills the same sections as the file, with the same contents list, and says what will be sent to whom before anything is sent.
- **Phone.** The side column becomes a four-item bar (Around you, Pinned, Directory, Find); the contents list becomes a row of jump links.

## UX copy
Titles are statements of fact ("Five of your people and things need you"). Permission is explained, not hidden ("Salary and payslips are kept by Payroll. Kristine and Payroll can see them; supervisors cannot."). Errors give the rule and an example ("An SSS number has 10 digits, like 34-1234567-8. This one has 9."). Buttons name the result ("Add Carlo Ramos").

## Accessibility (WCAG 2.1 AA review)
- **Contrast:** every text node on all seven pages measured in light and dark (`../shared/audit.mjs`): no failures. The highlighter sits behind ink-coloured text (over 12:1) and is never the only cue: highlighted lines also carry the action button, and pinned files carry a diamond with the name "Needs you".
- **Not colour or shape alone:** kind marks always sit beside the name and kind in words; statuses have a shape and a word.
- **Structure:** one `main`, headings in order, each file section a labelled region, the contents list a `nav` whose current item is set with `aria-current` as you scroll, skip link first.
- **Forms:** labels above fields, `aria-invalid` and `aria-describedby` on errors, summary with `role="alert"`, grouped checkboxes in fieldsets with legends, `inputmode` on number fields.
- **Targets:** 36 px on desktop, 44 px on a phone, 24 px checkboxes on a phone. No sideways scroll at 390 px; the directory table scrolls inside its own region.
- **Still to do in a build:** focus management when a pinned file is opened, a live region for "Approved", testing the long file with a screen reader's heading and landmark lists, and a "collapse section" control for very long files.

## Slop audit (Taste Engine `lookup_slop`)
| Dimension returned | Verdict |
|---|---|
| Side-tab accent border | **Reworked.** The contents list first marked the current section with a 2 px brand bar on its left edge; it now uses weight and a grey ground. |
| Nav positioning, logo ratio | **Confirmed.** The side column carries records, not a link list; the mark is 22 px beside 15 px labels. |
| Section layouts ("interchangeable template sections") | **Confirmed.** Sections differ by content: a callout, a fact list, three balances, rows with kind marks, a locked notice, a history. |
| Typographic play (single accent word) | **Confirmed.** The highlighter marks whole lines that need action, on every page, and encodes a state. |
| Alignment (everything centred) | **Clear.** Left-aligned, three unequal columns. |
| Colour blindness, contrast | **Confirmed** by the measured audit and the shape-and-word rule. |
Self-check against the brief's clusters: white ground and cool greys (not cream), maroon and gold (not terracotta), no broadsheet columns (rules separate sections in one reading column), no gradient, no emoji, no card grid, no accent bars, no icon boxes, no KPI tiles.

## Critique (design-critique, own drafts)
- **Works:** the name is the first thing read on every file; the gold line is the second; a supervisor answers "what is going on with Kristine?" on one page; permission boundaries are visible.
- **Moderate:** people whose job is a queue (IT support, payroll) lose their default view; the kind pages need the queue arrangement one click away (drawn as "Pipeline" and "Bids", not designed in depth). A long file hides lower sections; counts in the contents list and the scroll marker mitigate this, and collapsing should be added.
- **Minor:** four kind shapes are near the limit of what can be told apart at 28 px; a fifth kind should get an icon, not a shape. On the dark theme the primary button is a muted rose, which is weaker than in light.

## Applying it to CORE
1. Tokens and type: keep DM Sans, add Domine for `h1`/`h2`, move to the 13 / 15 / 20 / 32 scale and the +0.01 em small text. Half a day in `public/styles.css`.
2. A cross-module "file" endpoint per kind (employee, client, asset, project) that asks each module for its rows about that subject and applies the existing role checks per section. This is the main server work.
3. Pins and "opened lately" per user (new, small).
4. Home query: changes since the last visit for pinned and assigned subjects.
5. Side column and contents list replace the module sidebar; module pages remain reachable as arrangements. Every guide screenshot changes and `docs/guides/*.md` need a new "finding things" section. ATLAS (`lms/`) is not covered by this draft.

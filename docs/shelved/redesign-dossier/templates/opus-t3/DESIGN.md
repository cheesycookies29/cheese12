# Folio: every record is a page

## Direction

CORE holds records that people read, discuss and come back to: a bid that runs for weeks, an employee's history, a project task, an asset that moves between people. Today each lives in a different form layout. Folio gives them **one shape: a page**. A serif title names it, a property list under the title holds its facts (each editable in place), then its body, then what happened. Pages are **sheets laid on a desk**: the workspace tree sits on the grey desk, the page you're on is a white sheet, and opening something from a list lays **a second sheet over it** (the peek) so you never lose your place. Lists are database views with saved views as tabs, filter pills and a floating bulk bar. Home is your own page: today's agenda, what waits on you, and what you opened recently.

## References (measured in a browser on 1 December 2026; Taste Engine search was refused for lack of credits)

| Source | Measured | Taken |
|---|---|---|
| Attio (attio.com) | Inter 14 to 16 px, weight 500; Inter Display 600 at 40 to 64 px with -1.28 px tracking; radii 6, 8, 10, 12 px; cool neutral text lab(10.7) and muted lab(50.4) | **Record anatomy**: attribute list with label and value columns under the title, activity below, related records in a side column; 14.5 px property text; cool neutrals; 8 px controls |
| Notion (notion.com/product) | Text 16 px / 24; muted oklch(0.48); radii 4, 6, 8 px and pill buttons; 3 px x 11 px small buttons | **Page and peek** model, the page tree with disclosure arrows and pinned pages, saved views as tabs over a database, the "properties are fields" idea, dashed "+ Filter" pills |
| Source Serif 4 and Source Sans 3 (Adobe, on Google Fonts) | A designed pair with shared proportions | Serif for page titles only, so the title reads as the name of a document and the sans does all the work around it |

Not repeated: the shelved ledger (Plex, hairlines, ribbon) or register (warm neutrals). Avoided: cream ground with terracotta (the ground here is a cool grey-blue, the accent is the company's maroon), broadsheet columns, cards with accent rails, KPI tiles.

## Tokens

- **Colour (light / dark):** desk #E4E8EE / #101216, sheet #FFFFFF / #1B1E24, sheet-2 #F5F7FA / #22262D, line #E0E4EA / #2D323B, field-line #80889A / #6A7383, ink #1E2229 / #E7E9ED, ink-2 #434A55 / #C1C6CE, muted #5B626E / #9CA3AE, focus #1F4E8C / #9EC2F5 (blue, so it never reads as an error or as the brand). Brand #5D0013 for the current page, primary actions and selection wash; accent #C28618 kept for company theming.
- **Tag tints** (text on wash, all 6:1 or better): grey, blue, green, amber, red, plum.
- **Type:** Source Serif 4 600 (34 page, 28 sheet, 26 system headings) and Source Sans 3 (17 lede, 15 body, 14.5 properties, 13 meta). Fallbacks: Iowan Old Style / Georgia, Segoe UI / system-ui.
- **Space:** 4 px base; pages pad up to 72 px so the text column stays under 75 characters; wide views (boards, tables) pad 40 px.
- **Radius by layer:** 5 tag, 8 control, 10 box, 14 sheet.
- **Elevation is layering:** desk (none), sheet (1 px ring and a soft 20 px shadow), peek (a long shadow cast to the left, as if laid on top). The page under a peek dims.

## UX proposal

- **Navigation model:** a tree on the desk: Search, your page, Inbox, Pinned pages, then Workspaces (People and time, Projects, Sales and CRM, IT assets, Service Desk, Documents) that unfold to their views. Breadcrumbs on every sheet. Ctrl K search.
- **Information architecture:** one object model across modules: page = record (deal, employee, task, asset, ticket). Each page has properties, body, activity, linked pages. Lists are views of a collection with saved filters.
- **Moving between records:** from a list, a row opens as a peek (Esc closes, "Open as page" expands it); links inside a page open their page; pinned pages stay in the tree.
- **Density:** medium: 14.5 to 15 px, 40 px rows in tables, generous page margins for reading.
- **Keyboard:** Ctrl K search, Esc closes the peek, arrow keys and Enter in the tree (native `details`/`summary`), properties are buttons that open their editors.
- **Mobile (390 px):** the tree folds into a page button at the top (the breadcrumb of where you are); sheets go full width; the peek becomes a bottom sheet with a grab handle; table rows restack to two lines.
- **Journey checked (PM approves a timesheet on a phone):** Andrea's page, then "Waiting on you", then the timesheet as a bottom sheet with hours by day, Juan's note, and two equal buttons (Return with a note, Approve). Friction found: approving short hours needs context, so the missing hours and the employee's note sit above the buttons.

## Pages

`home.html` Andrea's day (Andrea Villanueva, PM). `module.html` Sales and CRM pipeline board with PhilGEPS bids (Mark Bautista). `list.html` IT asset inventory as a database view: saved views, search, filter pills, sort, three rows selected and a bulk bar (Ramon Garcia). `record.html` the DepEd Division of Quezon City ICT equipment bid: properties, line items that total ₱4,850,000.00, activity, documents and next steps. `form.html` Issue an asset as a peek sheet over the inventory, with two errors (the laptop is in repair; no recipient chosen). `mobile.html` Andrea's day and approving a timesheet at 390 px. `system.html` the design system in both themes.

## Accessibility

- Every text node checked in both themes: none below 4.5:1. Key pairs: ink on sheet 16.0 / 13.7, muted on sheet 6.1 / 6.6, muted on desk 5.0 / 7.4, tags 6.2 to 8.3. Field borders 3.6 / 3.5:1. Focus ring 8.3 / 9.1:1 against the sheet.
- The peek is a `role="dialog"` with `aria-modal`, and the page under it is `inert`, so focus and screen readers stay in the sheet; its error summary is focused on load and links to the fields.
- Sort state is on the header (`aria-sort`); tables have captions; the scrolling table region is focusable and labelled.
- Tree uses native disclosure (`details`/`summary`), so it works with keyboard and screen readers without script.
- Phone targets 44 px or more; the bottom sheet's actions are 48 px.

## Slop audit (Taste Engine `lookup_slop`, after composing)

| Check | Verdict |
|---|---|
| Serif page titles with a sans UI, white sheet on cool grey, maroon | Not matched to the cream/serif/terracotta cluster: confirmed. Contrast dimension confirmed after measuring. |
| Record page with properties, tree, peek | Side-tab accent: none used. Nav alignment: the tree is part of the desk, not a bar; confirmed. Spacing rhythm: dense properties against open body text; confirmed. |
| Pipeline board | Kanban cards are content, not decoration; one radius per layer. A loud green "won" lane in dark mode was **reworked** to a green heading only. |

## Critique (design-critique skill) and what changed

- First read: the serif title, then the properties. Right for a record; on Home the date title leads into the agenda.
- Fixed: the pipeline's fifth lane was cut off at 1440 (wide views now pad 40 px and lanes shrink to 184 px); lane totals read "3, ₱3,830,000" and now say "₱3,830,000 in 3 deals"; the pipeline total was wrong (now ₱28,640,000 across 8 open deals); the bulk bar now aligns with the table.
- Open: Home has no single primary action (by design: the "Waiting on you" list is the action); a build should add "Open as page" to every peek.

## Applying it to CORE

1. Tokens and the two Source fonts (self-hosted) into `public/css/styles.css`.
2. Shell in `public/index.html` and `app.js`: the sidebar becomes the tree (module routes already exist; pinned pages need a small per-user store); content renders inside a `.sheet`.
3. A shared record-page component (title, property list, body, activity, linked pages) used first by `crm.js` deals and `projects.js` tasks, then `employees.js`, `assets.js` and `helpdesk.js`. The audit log already records history for the activity column.
4. A peek container (route with `?peek=`) so list views open records over themselves; reuse the existing modal focus-trap code in `app.js`.
5. Saved views as tabs over existing list filters. Then guides and screenshots for each moved screen.

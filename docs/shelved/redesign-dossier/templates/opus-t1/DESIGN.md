# Switchboard: a queue-first, keyboard-first CORE

## Direction

CORE's people mostly arrive to do one thing that someone else started: approve a leave, answer IT, sign a form, finish a task. Today every module has its own dashboard, so that work is spread over six home pages. Switchboard puts it in one place. **Home is a queue**: every item from every module that needs you, grouped by when (Overdue, Today, Waiting on someone else, Later this week), with clock-in as the first line of the day. Modules move to a quiet rail, and **Ctrl K reaches anything**: a page, a person, a ticket, a "create" action. Lists open records **beside** themselves (split view), so a support person or an approver works down a list without losing their place. The look is deliberately low-key: one sans, small even type, lines instead of cards, and the brand used only for "where you are" and "what you chose".

## References (measured in a browser on 1 December 2026; Taste Engine search was refused for lack of credits)

| Source | Measured | Taken |
|---|---|---|
| Linear (linear.app) | Inter Variable, weight 510 titles with -1.4 px tracking; UI text 13 to 15 px; radii 4, 6, 8, 12 px; dark ground #08090A, surface #0F1011, text #F7F8F8 / #8A8F98 | The app anatomy: a chrome rail and one **inset rounded panel** holding the work; status as **shape glyphs** (dashed, empty, half, full); 13.5 px rows; the Ctrl K menu; a dark mode built on near-neutral greys |
| GitHub Primer, Data table page (primer.style) | 13 px text across 11,601 nodes; control radius 6 px, chip radius 3 px; subtle bg #F6F8FA | 6 px controls, 4 px chips and keys, the **pane-2** subtle background for group headers, counters beside nav items, table header weight and size |
| Superhuman (superhuman.com) | radius 8 and 12 px; key-hint language throughout the product story | **Visible shortcut hints** on rows, buttons and the palette footer, so keys are learned in place instead of from a help page |

Out of the shelved work: no hairline broadsheet, no IBM Plex, no maroon ribbon. Out of the AI clusters: no hero, no KPI tiles, no cards with accent rails, no gradients, no all-caps labels.

## Tokens

- **Colour (light / dark):** bg #F3F3F4 / #0D0E10, pane #FFFFFF / #16171A, pane-2 #F8F8F9 / #1C1D21, line #E7E7EA / #26272C, field-line #85868E / #6E6F78, ink #1A1B1E / #EDEDEF, ink-2 #3E3F45 / #C9CAD0, muted #62636B / #9C9DA5. Brand #5D0013 (dark: brand mixed 66% toward white for text, 12% for fills), accent #C28618 used only as "due soon" (accent-text = accent + 42% black). ok #17703A / #63CF8F, bad #B42318 / #FF8D7E, info #1F5BB8 / #8DB8FF. Selection = brand at 7% (dark 34%). Every brand shade is `color-mix()` from `--brand` and `--accent`, so a company's colours replace them.
- **Type:** Instrument Sans (Google Fonts) with Segoe UI / system-ui fallback; tabular figures everywhere. 22 / 18 / 15 / 13.5 / 12.5 / 11.5 px. 600 titles, 500 row titles and buttons, 400 text.
- **Space:** 4 px base: 4, 8, 12, 16, 24, 32, 48. Rows 36 px (52 with a second line).
- **Radius by size:** 4 chip and key, 6 control, 8 card and message, 10 panel, 12 popover.
- **Elevation:** flat panes separated by 1 px lines; only floating things (palette, dialogs, menus) have a shadow.

## UX proposal

- **Navigation model:** rail = Today, Inbox, Chat, then *Your modules*; the module you're in expands its own pages under its name (one level, no second sidebar). Ctrl K or `/` opens Go to (pages, records, people, create). Breadcrumbs in every panel bar.
- **Information architecture:** cross-module work lives on Today; module pages keep their real names (Projects board, Service Desk tickets). Records are full pages with a property column; lists show a record's preview on the right at 1100 px and wider.
- **Moving between records:** J and K move through any list, Enter opens, Esc returns, X selects for bulk; the record page has "3 of 16 in Board" with previous and next.
- **Density:** compact by default (36 px rows, 13.5 px). It suits HR, payroll, support and PMs who live in lists; employees see fewer, larger items on a phone.
- **Keyboard:** every action has a visible key: C create, A assign, S status, D due, I clock in, `?` lists them all.
- **Mobile (390 px):** the rail becomes five tabs (Today, Find, New, Inbox, Modules); split views become push navigation; clock-in becomes a full-width button; ticket replies get quick-reply chips and a pinned composer with a 44 px send button.
- **Journey checked (employee answers IT):** notification, then Today row "Laptop battery drains very fast, Reply", then ticket with Carlo's message, then a quick reply. Three taps on a phone, Enter plus Ctrl Enter at a desk. Friction found: the old app needed the module switcher first; here the queue removes that step.

## Pages

`home.html` Today (Juan Dela Cruz). `module.html` Projects, LMS phase 2 board (Andrea Villanueva). `list.html` Service Desk open tickets with filters, sort, bulk bar and preview (Carlo Reyes). `record.html` task LEA-7 with sub-tasks, activity, properties and links. `form.html` Log a ticket dialog with an error summary, an empty subject and an over-size attachment. `mobile.html` Today and a ticket reply at 390 px. `system.html` the design system, light and dark side by side.

## Accessibility

- Contrast measured on every text node of every page in both themes (script in `_src/a11y.mjs`): no text below 4.5:1 (3:1 for large). Key pairs: ink 17.2 / 15.3, muted on pane 6.0 / 6.6, muted on bg 5.4 / 7.2, white on brand 14.2, errors 6.6 / 8.0. Field borders 3.6:1 in both themes (WCAG 1.4.11).
- Focus: 2 px brand ring with 2 px offset; rows use an inset ring so the pane doesn't clip it. Dialogs use `<dialog>.showModal()` so focus is trapped and Esc closes.
- Status is shape plus word, never colour alone; priority bars and unread dots carry `role="img"` with a label.
- Errors: summary at the top, focused on submit, linking to each field; each field has `aria-invalid` and `aria-describedby` to its message; messages say what happened and how to fix it.
- Skip link, landmarks, `lang`, reduced motion respected, no sideways scroll at 390 px on any page.
- For the build: rows should become a real `grid` with roving tabindex (the draft uses focusable rows with `aria-current`); targets in the dense desktop view are 26 to 30 px (above the 24 px WCAG 2.2 AA minimum), 44 px on phones.

## Slop audit (Taste Engine `lookup_slop`, after composing)

| Check | Verdict |
|---|---|
| Queue home, inset panel, key hints, status glyphs | Flagged *side-tab accent*: the selected row had a 2 px brand bar on its left edge, and error inputs had a 3 px inset stripe. **Reworked**: selection is now a brand wash plus a brand-coloured title; errors use a full 1.5 px red border. |
| Nav alignment, margins, grid | Confirmed: the shell uses the full canvas; panel edges and the rail align. |
| Form (stacked fields) | Confirmed "good", not "great": the dialog pairs fields and uses a segmented control; it is a utility dialog, kept plain on purpose. |

## Critique (design-critique skill) and what changed

- First read: the clock-in line, then the overdue task. Right for 8:52 AM.
- Fixed: Home repeated the module list already in the rail; removed it (the side column now holds leave and pay only). "Notifications" in the rail and "Alerts" in the phone tabs were renamed to **Inbox** in both. The segmented control stretched full width; now sized to its content.
- Open: the board and list have no saved views yet; the palette's "People" group would need the directory's permissions.

## Applying it to CORE

1. `public/css/styles.css` already has `--brand` and `--accent`; add the neutral and state tokens above and point the existing names (`--surface`, `--border`, `--muted`) at them, so most screens shift without markup changes.
2. Shell (`public/index.html`, the sidebar built in `public/js/app.js`): replace the per-module sidebar with the one rail and an inset panel; keep the existing fold and drawer code for small screens.
3. New: a Today view that aggregates what `approvals.js`, `helpdesk.js`, `projects.js`, `requests.js` and Document circulation already know for the signed-in user (one API endpoint returning queue items with module, ref, title, due and who it waits on).
4. New: the Go to palette (routes from `app.js`, people from the employee list, create actions per role) and the J/K/Enter/X key layer on list views.
5. Split view for Service Desk and Approvals first, then other lists. Then guides, screenshots and a what's-new line, as the repository requires.

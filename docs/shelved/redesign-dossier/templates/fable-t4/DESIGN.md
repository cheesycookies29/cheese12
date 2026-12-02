# Template 4: Relay

**Direction.** CORE arranged by what is moving and who has it now. Every module in CORE is already a flow with named stages (a leave request goes Filed, Supervisor, HR; a ticket goes New, Open, Waiting on requester, Resolved; a bid goes Preparing, Submitted, Bid opening, Post-qualification, Award), but today each module draws its stages differently. Relay gives them one device, the **stage track**, and builds the product around it: home lists what is *with you*, lists are filtered by stage, a record opens on its track with the next step under it, and a form shows who will receive it before you send it. There is no sidebar and no tab row: the **path bar** is the navigation.

## References
| Reference | What was measured or observed | What was taken |
|---|---|---|
| anthropic.com and claude.com (measured 2 Dec 2026, `../refs/anthropic-type.json`) | Serif for display and page headings only, weight 400 to 500, line-height 1.0 to 1.25, tracking 0 to -0.01 em. Sans for everything else: body 400 at 1.5 to 1.6, small text opened by +0.01 em (12 to 13 px) and +0.018 em (11 px), sans headings 600 to 700, buttons 15 px at 400 to 500. Scale close to a major third above body. Sans and serif share x-height 0.51 em and cap height 0.75 em. | **The typographic system only**: roles, scale, leading, tracking, weights. No colours, no logo, no layout, no product names. |
| CORE itself (`public/help/img/approver-detail.jpg`, `desk-queue.jpg`; `docs/guides/sales.md`) | An "Approval route" with numbered steps in the approver dialog; a "stage bar" on deals; ticket statuses New, Open, Waiting on requester | The stage names and labels, used as they are. Relay makes the approval route the page, not a panel in a dialog. |
| Philippine office routing slips (physical) | A slip stapled to a document listing who has had it, who has it, and where it goes next | The home page's two lists, "With you now" and "Passed on", and the one-line route under every item |
| Vercel and GitHub context switchers (pattern, from public documentation; not measured this round) | Breadcrumb segments that open a menu of siblings | The path bar: each level is a switcher, so there is no second navigation to learn |
| GOV.UK error summary (used in round 1 for behaviour) | Summary above the form linking to each field | Error summary and "say what to enter" wording |

Taste Engine `search_brands` was not used (it has refused for lack of credits); `lookup_slop` was used for the audit below.

## Type: measurements and chosen faces
Anthropic's faces are proprietary and are **not used, downloaded or referenced**. They were measured in the browser and 284 Google Fonts families were measured with the same functions (`../refs/anthropic-measure.mjs`, `candidates-measure.mjs`, `rank.mjs`).

| Per 1 em, weight 400 | Reference sans | **Instrument Sans** | Reference serif | **Literata** |
|---|---|---|---|---|
| x-height | 0.510 | 0.510 (same) | 0.510 | 0.5075 (-0.5%) |
| Cap height | 0.750 | 0.720 (-4%) | 0.750 | 0.700 (-6.7%) |
| Average lowercase width | 0.531 | 0.523 (-1.6%) | 0.542 | 0.549 (+1.3%) |
| Average character width, running text | 0.471 | 0.468 (-0.7%) | 0.467 | 0.479 (+2.6%) |
| Stem | 0.0925 | 0.080 (-13.5%) | 0.0975 | 0.0925 (-5%) |
| Stroke contrast (thick / thin of o) | 1.19 | 1.22 | 2.05 | 1.78 |
| Per-glyph advance error (RMS) | | 6.75%, the lowest of 125 sans | | 8.5% |
| Dots of i | square | square | round | round |

- **Instrument Sans** (OFL) is the closest sans in proportion: same x-height, same set width, same closed apertures (c aperture 0.34 against 0.38) and square dots. **Where it differs:** its g is single-storey where the reference has a double-storey g, it is about 13% lighter at 400, and its figures are 8% wider. In the combined ranking the different g costs it five points (11th of 125); it was chosen for this template because proportion decides how a dense screen sets.
- **Literata** (OFL) has the closest x-height of the 128 serifs and the second-lowest metric distance. **Where it differs:** lower stroke contrast (1.78 against 2.05), more open apertures and shorter capitals, so it reads a little softer and more bookish.
- Together they keep the reference's defining property: **sans and serif share an x-height** (within 0.5%), so a serif title and a sans label on the same line look the same size.
- **Noto Sans Mono** is the closest mono (distance 1.75) and is used only for token names on `system.html`. Application pages use the sans with tabular figures; a mono for data labels is a known tell.
- Rejected: Libre Caslon Text (ranked first, but no 500 weight and a period look), Fraunces (second; the display serif of the cream-and-terracotta cluster), Source Serif 4 (used by Folio), Inter (x-height 7% too tall).

**Scale used** (from the measured one, reduced for an application): 12, 13, 15 body, 21, 26, 33, 41. Body 15/1.55; small 13/1.54 +0.01 em; titles Literata 500 at 1.15 to 1.25, -0.01 em at 33 px and up; item titles and buttons in the sans at 500 to 600. No uppercase labels.

## Tokens
- **Brand (replaceable):** `--brand` #5D0013, `--accent` #C28618. Brand = done stages, primary button, links, focus. Accent = "with you now" (current node halo, route chip, next-step callout) and the forecast weight bar.
- **Light / dark:** bg #F3F1F4 / #131014, surface #FFFFFF / #1C181E, sunken #E9E6EB / #0D0B0E, line #DAD5DD / #302A33, control border #8B8391 / #746C79, ink #1B171D / #EEEAF0, ink-2 #443E48 / #C4BDC8, ink-3 #625B67 / #A199A6. Neutrals carry a trace of plum (the maroon's hue at very low chroma), not a warm paper tone.
- **Status:** ok #1C6B48 / #6FC79A, warn #855600 / #E2B255, bad #A8261C / #F28D82, info #24588F / #86B6EA, each with a tint. Always a shape and a word as well.
- **Space** 4, 8, 12, 16, 20, 24, 32, 40, 56. **Radius** 4 tags, 8 controls, 12 panels, 14 menus, circle for nodes and people. **Elevation:** one shadow, for menus only.

## UX proposal
- **Navigation model: the path is the navigation.** `With you (6) / Sales & CRM / Bids / QC e-permit system`. Each step opens its siblings, so changing module, view or record never means going back. "With you" is always the first step and carries the count.
- **Home answers one question: what is waiting on me?** "With you now", oldest first, each with its route in one line and the action that passes it on. "Passed on" shows who has what you sent and for how long. Your day is itself a track: Clocked in, Lunch, Clock out.
- **Module pages are the flow.** Sales opens on deals hung from their stages with value and forecast weight per stage; bids follow with their own route.
- **Lists filter by stage first.** The stage strip is the status filter and shows where things pile up (5 open, 2 past due). Search, priority, category, assignee, sort, a board view and bulk "Move to stage" sit on one row.
- **Records open on the track and the next step**, then details, the checklist that gates the next stage, activity and related records.
- **Forms show where they go** before you send; the button is named for the hand-off ("Send to Andrea Villanueva"). Errors are summarised at the top and explained at the field.
- **Phone:** the path shows the last two levels, tracks turn vertical, and four destinations sit in a bottom bar: With you, Passed on, Start, Find.

## UX copy
Buttons name the hand-off ("Approve and pass to HR", "Mark as submitted"). Errors say what is wrong and what to enter ("The last day is before the first day. Choose 21 December or later."). The empty state says what is true and what to do ("Nothing is with you. Three things you passed on are still with other people."). Sentence case, no all-caps, CORE's own labels kept (Approved budget (ABC), Waiting on requester, Return for revision).

## Accessibility (WCAG 2.1 AA review)
- **Contrast:** every text node on all seven pages was measured against its background in light and dark (`../shared/audit.mjs`): no failures at 4.5:1 (3:1 for large text). Control borders are 3.5:1 or more.
- **Not colour alone:** stages are done (filled, tick), now (ring and halo, bold label, `aria-current="step"`) or next (hollow, dashed line); statuses carry a shape and a word.
- **Keyboard:** skip link, logical order (logo, path, find, account, then content). Path switchers are buttons with `aria-expanded` and `aria-controls`; Enter opens, Escape closes (checked in Playwright). Focus ring 2 px with a 2 px gap, never removed.
- **Forms:** labels above fields, errors tied with `aria-describedby`, `aria-invalid`, summary with `role="alert"`, radio group in a fieldset with a legend.
- **Targets:** 36 px on desktop, 44 px on a phone; checkboxes and radios 24 px on a phone. No sideways scroll at 390 px (checked on every page; the ticket table scrolls inside its own region).
- **Still to do in a build:** arrow-key movement inside the switcher menus, focus return on close, a live region for "Moved to Proposal", and a screen-reader pass with NVDA and VoiceOver.

## Slop audit (Taste Engine `lookup_slop`)
| Dimension returned | Verdict |
|---|---|
| Nav bar order and alignment ("logo left, links, CTA right") | **Reworked.** The bar carries the path, not a link row, and its left edge was moved onto the content's 40 px grid line. |
| Side-tab accent border | **Clear.** No one-sided borders anywhere. |
| Title / body / CTA stack | **Confirmed.** Page heads put the action beside the title; the next-step callout puts it beside the text. |
| Colour blindness | **Confirmed.** Shape and word on every status and stage. |
| Contrast, brightness system | **Confirmed** by the measured audit. |
Self-check against the brief's clusters: no cream ground, no terracotta, no near-black with an acid accent, no broadsheet rules, no gradient, no emoji, nothing centred, three radii by role, no accent bars, no icon boxes, no KPI tiles (stage counts are filters, not tiles).

## Critique (design-critique, own drafts)
- **Works:** the eye lands on the title sentence, then the track, then the first item's button; one device explains every module; "Passed on" answers "who has my request?", which CORE cannot show today.
- **Moderate:** on home, six items with up to three buttons each is a lot of maroon; Reject was made quiet, and a build should collapse Return and Reject behind one "Other" control past the third item. On the list, the four-bar stage mark and the status word say the same thing; keep one on narrow screens.
- **Minor:** modules without real stages (Chat, PDF Studio, Admin settings) do not fit the model and need a plain page type.

## Applying it to CORE
1. Tokens and fonts: replace DM Sans with Instrument Sans and add Literata for `h1`/`h2`; move the scale to 13 / 15 / 21 / 33. About a day in `public/styles.css`, plus the guide screenshots.
2. Path bar: replace the sidebar and module header with one component fed by the existing module and view lists. This is the large change; it touches every page shell.
3. Stage track: one component, fed by each module's existing status lists (deal stages, ticket statuses, approval routes, asset statuses, project task statuses).
4. Home: a cross-module "with you / passed on" query. The approvals, tickets, tasks and circulation data exist; the query is new.
5. Guides: every screenshot changes; `docs/guides/*.md` need the navigation wording rewritten. ATLAS (`lms/`) is not covered by this draft.

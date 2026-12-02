# Template 4: Dossier

*Opus draft, 2 December 2026. Static prototype with example data; not wired to CORE. Pages are generated from `src/` with `node ../refs/tools/build.mjs t4`.*

## Direction

Most questions people bring to CORE are about **someone or something**, not about a module: *what is going on with Juan?*, *where are we with DepEd Quezon City?*, *who has laptop LTDC-LAP-0231?* Today the answer is spread over HR, IT Asset Management, Service Desk, Projects, Sales and Payroll, each with its own menu and its own record page.

Dossier navigates CORE **by the things work is about**: people, clients and agencies, projects, sites and equipment. Each has a dossier, one page that gathers every module's records about it, with **lenses** (Time and leave, Equipment, Tickets, Projects, Documents, Pay) instead of separate modules, and a **Connections** column that links to the dossiers it touches (reports to, works with, works on, serves, holds, clocks in at). The module lists still exist, demoted to **Registers** at the foot of the directory, for the people whose job is a whole register (payroll, the asset inventory, the ticket queue).

Typographically it takes **claude.com's role split**: a text serif for names and titles, a sans for everything read in passing or pressed. The serif carries the identity of each dossier, which is the point of the direction: Juan dela Cruz, DepEd Division of Quezon City and Marikina e-Permit rollout are set like names on a file, while dates, amounts, buttons and statuses stay in a quiet sans.

How it differs from the six existing templates: Workbench, Binder, Daybook, Switchboard, Plaza and Folio all navigate by module, by time or by task. Dossier navigates by **entity and relationship**. Its home is not a queue, timeline or launcher but *your circle* (the people, organizations and projects you are responsible for, each with what is live for them across modules). Folio also makes a record a page, but its tree is a workspace of modules and pages; Dossier's directory is a list of kinds of thing, and moving between records follows relationships, not a tree.

## References

| Reference | What was taken | Where it shows |
|---|---|---|
| claude.com (measured in Playwright, `../refs/anthropic-type.json`) | The type system only: serif display 400 at 56/64.4 and section serif 500, sans body 17/27.2 and interface 15/24, 12 px labels with +1% tracking, buttons at line-height 1 | Every page; table in `system.html` |
| The Philippine **201 file** (the personnel folder every HR office keeps) | One folder per person that collects everything about them | The person dossier (`record.html`) |
| Salesforce Customer 360 and HubSpot record associations (public docs) | An account page that lists every related record from other objects | Clients and agencies (`module.html`), Connections column |
| Wikipedia infobox and "What links here" | Facts as a compact label and value grid; incoming links as navigation | Facts grid and Connections on a dossier |
| CORE itself (`public/help/img`, `docs/guides`) | Real labels and rules: immediate supervisor, approval levels, DTR, geofenced clock-in, PhilGEPS bids, `BID-` and `CT-` codes, remarks | All example data |

## The type: measured, then matched

Anthropic Sans and Anthropic Serif are proprietary. They were only rendered by the browser to be measured; nothing was downloaded, copied or referenced. Method, raw values and the full ranking are in `../refs/anthropic-type.json` (scripts `../refs/probe*.mjs`, `compare.mjs`, `rerank.mjs`, `pick.mjs`; eye check in `../refs/specimens.png` and `specimens2.png`).

**Measured on claude.com at 1440 px:** h1 serif 400, 56/64.4; h2 serif 500, 52/62.4; card titles serif 500, 32/35.2; FAQ questions serif 500, 19/22.8; lead serif 400, 18/24.75; body sans 400, 17/27.2; interface sans 400, 15/24; labels sans 400 to 500, 12/19.2, +0.12 px; buttons sans 500, 15/15 and 17/17.

**Glyph metrics (per em, canvas at 200 px):** Anthropic Sans 400 x-height 0.510, cap 0.750, average advance 0.465, stem 0.095, stroke contrast 1.15. Anthropic Serif 400 x-height 0.510, cap 0.750, advance 0.467, stem 0.102, contrast 2.05; at 500, advance 0.477, stem 0.125, contrast 2.17.

**Chosen pair (closest overall by the combined score, checked by eye):**

| Role | Open face | How close | Where it differs |
|---|---|---|---|
| Interface, body, data | **Figtree**, text at weight 460 | First on the combined score (60 sans measured for metrics, the closest 37 also for stroke). At 500: x-height −2.0%, average width −0.1%, per-glyph advance 6.8% off with 0.975 correlation, stem +3%, contrast 1.11 vs 1.15 | Cap height 6% lower, so capitals and figures sit a little smaller; rounder, more geometric `a`, `g` and `t`; Anthropic Sans is a touch more humanist. No peso sign: Inter is loaded as a one-glyph subset (`text=₱`) and sits second in the sans stack, so ₱ stays a two-bar sans glyph |
| Names, titles, section heads | **Literata** (optical sizes on), 400 for display and titles, 500 for sections | Fourth on the combined score at 400 (after Gelasio, PT Serif and Hedvig Letters Serif, out of 120 serifs) and the only one exact on both x-height and stem. At 400: x-height 0.0%, stem 0%, width +3.2%, advance correlation 0.972. At 500: stem −2%, width +3.0% | Lower stroke contrast (1.71 vs 2.05), so it reads sturdier and a little wider; serifs are more wedged. Gelasio and PT Serif scored marginally better on contrast but have old-style figures (Gelasio) or a dated texture at display sizes (PT Serif); Hedvig Letters Serif went to Template 5 |
| Mono | none | Spline Sans Mono was closest to Anthropic Mono (x-height +1.9%, same 0.6 em advance) | A mono for small labels is a known generated-UI tell; asset tags and amounts use the sans with tabular figures |

Instrument Sans matched Anthropic Sans at 600 better still (stem −4%, x-height −2.9%), but Switchboard already uses it, so Template 5 takes the next distinct candidate and this template the closest text match.

**Scale in use:** 12 label (580, +1%), 13 meta (+1%), 14 table, 15 interface, 17 lead, 19 / 24 / 32 serif heads, 40 page title, 56 display. Line heights 1.6 for sans text (claude.com), 1.15 to 1.2 for serif heads. Weights were re-mapped by stem width, not by name: Anthropic Sans 400 ≈ Figtree 460; Anthropic Sans 500 ≈ Figtree 580; 600 ≈ Figtree 700.

## UI proposal

- **Shell:** a top bar whose main control is the directory search (*Find a person, client, project, site or item*), aligned to the content column; a directory column (Your circle, People, Clients and agencies, Projects, Sites, Equipment, then Pinned dossiers, then Registers); the page.
- **Shape tells the kind of thing:** people are round marks, organizations square, projects a leaf (two rounded corners), sites a pin. Colour is not used for kind.
- **Dossier page:** serif name at 56 px, one sentence of who this is in relation to you, three statuses, lenses, then the main column (anything waiting on you, Facts, the lens content, Activity merged from every module with its source) and the Connections column.
- **Statuses** are words with a shape: filled dot (done, on site), diamond (due, late, in repair), square (rejected, leaving), half dot (in progress, remote), triangle (waiting on you). Never colour alone.
- **Colour:** white ground, cool ink greys, the brand maroon for primary buttons, links and the current lens; gold only in the mark and in the soft fill of *waiting on you*. No cream, no clay, no gradients.

## UX proposal

- **Navigation model:** directory of kinds, then a list of that kind, then a dossier, then a lens. Every link inside a dossier goes to another dossier, so people move by relationship (Juan, then his manager, then her project, then its client) and the breadcrumb reads as that path. Ctrl K jumps to any dossier.
- **Information architecture:** one object model across modules. Modules become lenses on a dossier and registers in the directory. Permissions shape the lenses: Maria, a supervisor, sees Juan's time and equipment but Pay is locked and says who can open it.
- **Home is your circle:** for a manager, the people they lead, the organizations they handle and their projects, each row showing what is live across modules and what waits on them. "Since yesterday" is grouped by dossier, not by module.
- **Decisions in context:** a pending request appears at the top of the dossier it concerns, with the reason, the balance after, who else is away, and Approve / Return with remarks / Reject. The approver never decides without the person's context.
- **Creating things creates dossiers:** *Add a person* shows what the new dossier will connect to (supervisor, department, clock-in site, prorated leave, payroll cut-off, an IT laptop request) and catches a likely rehire before a duplicate is made.
- **Phone:** an employee's home is their own dossier (clock in, what waits on others, what they hold, pay and leave); clock-in shows the geofence and distance before the button.
- **Journey checked (manager approves leave):** home row "Juan dela Cruz, Leave: Vacation leave 8 to 9 Dec" → Juan's dossier with the request at the top → Approve. Friction found and removed: the first draft opened the leave register; the decision lost the context of Juan's equipment and projects, so it moved into his dossier.

## Tokens

| Token | Light | Dark |
|---|---|---|
| `--brand` (replaceable) | #5D0013 | button fill #8F1D38 (`--accent`) |
| `--brand-gold` (replaceable) | #C28618 | mark only; `--gold-ink` #EDC473 for focus and current lens |
| `--bg` / `--rail` / `--raised` / `--sunk` | #FFFFFF / #F4F5F7 / #FFFFFF / #F1F2F5 | #14161A / #191C21 / #1D2026 / #101215 |
| `--ink` / `--ink-2` / `--ink-3` | #191C21 (17.1:1) / #4B5261 (7.8:1) / #626A77 (5.5:1) | #ECEEF1 (15.6:1) / #B4BAC5 (9.3:1) / #9BA2AE (7.1:1) |
| `--line` / `--line-2` / `--ctl` | #E1E4E9 / #C6CBD3 / #7E8591 (3.7:1, field borders) | #2A2F37 / #3B414B / #858D9B |
| `--link` | #7C0A23 (10.9:1) | #F2A9B8 (9.6:1) |
| Status text on soft fill | ok 5.7, warn 5.5, bad 6.5, info 6.5 | 7.9, 8.3, 7.9, 8.2 |
| Space | 4, 8, 12, 16, 24, 32, 48, 64 | |
| Radius | 4 org mark, 6 controls, 10 panels, pill for tags | |
| Elevation | e1 selected, e2 menus, e3 heavy overlays | stronger shadows in dark |

## Accessibility

- Automated pass (`../refs/tools/a11y.mjs`, every page, light and dark): no text below 4.5:1 (3:1 for large), no unnamed control.
- Field borders 3.7:1 (WCAG 1.4.11); focus is a 2 px maroon outline (gold in dark) on every control; skip link on desktop pages.
- Target size (`../refs/tools/targets.mjs`, 390 px): every control at least 24 px; phone controls 44 to 48 px; checkboxes grow to 24 px on phones. Remaining small items are inline links inside sentences (exempt) and radios inside their full-size labels.
- No sideways scroll at 390 px on any page; at 720 px (200% zoom of 1440) the people table drops two columns instead of scrolling.
- Statuses carry a word and a shape; the locked Pay lens is text, not a dead link, with a screen-reader note. Errors are listed in a summary with links to each field, and each field names the fix (*This has 9 digits. Add the 3-digit branch code*).
- Known gap: stacked tables on phones use `display: block`, which drops table semantics in some screen readers; a build would use a list layout instead.

## Slop audit (Taste Engine `lookup_slop`)

| Choice checked | Flag | Verdict |
|---|---|---|
| Serif names in tables, white ground, maroon primary, shaped marks | Nav "left logo, right links" template; section layouts | **Reworked:** the search now starts on the content column's edge, so the top bar follows the grid beneath it. Sections are structured by entity, not a landing template: confirmed |
| Error state on fields | Side-tab accent (inset 3 px left bar on a rounded field) | **Reworked:** a full 2 px border instead |
| Connections sidebar with labelled relationships | Side-tab accent, template sections | **Confirmed:** no side stripes; the spine is a label and value list |
| Dark mode #14161A with rose links and gold focus | Contrast, colour blindness | **Confirmed:** all text 4.5:1 or more; statuses have shapes |
| Brief's clusters (cream + serif + terracotta, acid pop, broadsheet rules, gradients, emoji, centred stacks, one radius, accent bars, KPI tiles) | | None used. Tables have hairlines but a 6/10 px radius family and open spacing, not a dense broadsheet; no page opens with KPI tiles (the sales page opens with a sentence) |

## Critique (design-critique skill, on the renders in `shots/`)

- **First impression:** the serif names lead the eye, which is right for this direction; the page reads as *about people* within two seconds.
- **Works:** the request sits inside the dossier with its context; Connections makes cross-module jumps obvious; the same row anatomy (mark, serif name, role) repeats across home, people and clients.
- **Moderate:** on home, the "Waiting on you" column carries both a tag and a link per row, which is busy; a build could fold the tag into the link. The Clients page mixes deal, bid and contract rows in one table per organization; the kind label helps, but a sales officer scanning only bids would want the bid view (kept as *Pipeline board*).
- **Minor:** the Figtree text weight of 460 needs a variable font; static fallbacks would show 400 and look lighter.

## Pages

`home.html` Maria Santos's circle. `module.html` Sales and CRM as Clients and agencies, grouped by organization. `list.html` People register with saved views, search, filter chips, sort, three selected and a bulk bar. `record.html` Juan dela Cruz's dossier with a leave request to decide. `form.html` Add a person, with two errors and a possible rehire. `mobile.html` Juan's own dossier and clock-in at 390 px. `system.html` tokens, type with the measured values, components. Renders in `shots/`.

## What applying it to CORE would take

1. **A relationship index**, the real work: a server-side table of edges (person reports to person, person holds asset, person works on project, deal belongs to account, ticket raised by person, site where person clocks in), built from the foreign keys CORE already has, so a dossier can be assembled with one query per lens.
2. **A dossier page per kind** (person, organization, project, site, asset) that renders lenses from existing module endpoints, with the module's own permission checks deciding which lenses show.
3. **Directory search** across people, accounts, projects, sites and assets (CORE's sales search already covers part of this).
4. **Registers** = today's module pages, linked from the directory; nothing is removed, so the change can ship lens by lens.
5. **Type:** load Figtree and Literata from Google Fonts or self-host them (both SIL Open Font License); swap `--brand` and `--brand-gold` if the brand changes. Update the user guides in `docs/guides` and retake the help screenshots in `public/help/img`, since every page's navigation changes.

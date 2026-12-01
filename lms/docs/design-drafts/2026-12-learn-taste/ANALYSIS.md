# ATLAS Learn redesign study, December 2026: analysis

Analysis only. Nothing in `lms/public`, `lms/server` or `lms/shared` was changed and no draft pages were built.
The specification is `BRAND.json` beside this file; the evidence is in `study/`.

## Read this first: the reference board is provisional

The owner asked for Taste Engine's `taste-director`. Its skill files were read and steps 1 to 5 were followed. But
the account has **0 credits**:

- `search_brands` failed with "insufficient credits", at both deep and fast.
- `extract_website` and `search_similar_brands`, which also cost credits, could not be used.
- `lookup_slop` and `get_skill` are free and worked.

So the board below was **hand-picked, not ranked by the engine**. Each reference was captured live with Playwright:

- screenshots at 1440 and 390;
- computed styles;
- the stylesheet rules of the components used.

These are in `study/refs/`, `study/refs/css/` and `study/refs/measurements.json`. Every value in `BRAND.json` is
cited to one of those captures, to `lms/docs/BRAND.md`, or to the November drafts.

The skill's rule "rank determines authority" could not be met; the order within each set is my own judgment. Before
the drafts are built, either top up the credits and rerun the queries listed below, or accept this board as it stands.

## 1. Audit of today's Learn

A throwaway server ran the demo school (Lancaster Academy). Twenty-one screens were captured as student.demo,
teacher.demo and parent.demo at 1440 and 390: `study/audit/<screen>-1440.jpg` and `-390.jpg`, with measurements in
`study/audit/measurements.json`. The server was stopped afterwards.

What the measurements say:

- **One surface recipe.** `.card` is a white box on `#F5F5F5`, used on 16 of 21 screens and up to 7 times on one
  (`teacher-quiz-results`). Its recipe:
  - 12px radius;
  - a 1px `#E5E7EB` border;
  - the shadow `0 1px 2px rgba(16,24,40,.05)`.
- **One type recipe.** DM Sans at a 14px root for everything. Headings are bold 26px. Table headers and group labels
  are 12px uppercase with letter-spacing.
- **Pills.** `.badge` has a 999px radius.
  - The gradebook shows 15 for 10 students (`teacher-gradebook-1440.jpg`).
  - The parent home shows 10 (`parent-home-1440.jpg`).
  - A four-row activity list shows 8 (`student-class-activities-1440.jpg`).
- **Icons.** There are 23 to 59 inline SVGs per page: one beside every sidebar item, tab, section heading and button,
  and one in a 36px tinted rounded tile at the start of every list row.
- **Low density where teachers need it.** Gradebook rows are 65px and attendance rows 63px. Only 6 of 10 students fit
  on a 1440×900 screen, and the Save button sits below all of them.
- **Phone.**
  - At 390 the class page shows three of six tabs; the rest are off-screen with no cue
    (`student-class-activities-390.jpg`).
  - Tables restack into label-and-value cards, so four activities take 1,392px.
  - The gradebook keeps its table, but at 65 to 100px per row (`teacher-gradebook-390.jpg`).

### What reads as AI-default

1. Rounded white cards on grey for every block, including cards inside cards (parent home, quiz facts).
2. Stat blocks: a small grey label over a big bold number (`parent-home`, `student-grades`, `student-quiz`).
3. Cards with a coloured edge: a burgundy top stripe on each class card, and a thick burgundy left border on the
   class header.
4. Pastel pill badges on every row, in five hues.
5. An icon-left sidebar whose current item is a tinted pill, and a top bar of six circular icon buttons with red
   count bubbles and an initials avatar.
6. An icon in a tinted rounded tile in front of every list row.
7. "Good afternoon, Carlo" as the page headline, with middle-dot meta lines under everything.
8. Uppercase tracked micro-labels (ACTIVITY, TYPE, WINDOW, OPENING SOON, STUDENTS).
9. A six-hue calendar (blue, orange, red, burgundy, green, purple) where colour alone carries the category.
10. The shared empty state: centred, a 40px icon, a heading and muted text (`styles.css` line 179, `shell.js` lines
    248 to 251). No audited screen showed it, but every error and empty list uses it.

### Worth keeping

- **The information itself is right:**
  - the to-do list leads the student home;
  - "To grade" leads the teacher home;
  - the parent sees four figures per student.
- **The copy is plain and specific:** "Ten minutes, two attempts. Your best score counts."
- **The colour set-up:** colours already derive from `--brand` with `color-mix`, and `--muted` was chosen for 5:1.
- **Inline empty states are already good:** "No classes today.", "You haven't taken this quiz yet."
- **Smaller details:**
  - the em dash for an empty score;
  - breadcrumbs;
  - the quiet wordmark;
  - dark mode;
  - the dashed block for a pending class on the schedule.

## 2. Slop verdicts (`lookup_slop`)

Twelve patterns were looked up. The rubric is written for marketing pages, so some matches are loose; the table gives
both the dimension returned and my verdict.

| Pattern in Learn | Closest dimension (similarity) | Verdict |
| --- | --- | --- |
| Class card top stripe, class header left border, thin progress bar | 24 Side-Tab Accent Border (0.81) | **Slop.** "The most recognizable tell of AI-generated UI." Remove. |
| White 12px cards with border and faint shadow on `#F5F5F5` | 24 (0.74), 05 Components (0.69), 23 Section Layouts (0.66) | **Slop:** "template-based, sections are interchangeable." One sheet per screen instead. |
| Tall padded table rows; rows restacked as cards on phone | 24 (0.70), 04 Spacing (0.68) | **Slop:** every block has the same weight. Two densities instead. |
| Pastel pill badges on every row | 24 (0.67), c02 Colour blindness (0.64) | **Slop** where hue carries the meaning. Status becomes a word; a tag only where action is needed. |
| One sans at 14px, bold headings, tracked uppercase labels | 13 Conventional elements (0.69), 04 Spacing (0.68) | **Flat rather than slop:** "orderly, neat, yet predictable." Add a second voice and drop the capitals. |
| Greeting headline and middle-dot meta | 24 (0.65), 23 (0.64) | **Template.** The date and the work lead instead. |
| Icon tile before every row | 24 (0.65), 23 (0.59) | **Template decoration.** Remove. |
| Empty state centred with a big icon | 23 (0.63), 03 Alignments (0.63) | **Slop:** "every heading, paragraph and button is centered." One left-aligned sentence. |
| Six-hue calendar | c02 (0.63), c03 Saturation (0.61) | **Fails "meaning never depends on hue alone".** Words and mark shapes. |
| Stat blocks | 24 (0.61), 05 (0.59) | **Weak match**, but the same card-in-card recipe. Summary list instead. |
| Icon-left sidebar with pill current item | 24 (0.62), 07 Nav positioning (0.54) | **Boilerplate:** "feels like it came from a boilerplate." Text-only navigation. |
| Circular icon buttons and avatar in the top bar | 09 Nav order (0.37) | **No real match.** Kept on the list from the audit, not from the tool. |

## 3. The reference board

### Queries (to rerun when credits allow; deep, top_k 6)

1. **The prompt's own:** "learning management system for a public university: classes, assignments, quizzes,
   grades, calendar for students, teachers and parents".
2. **The tone as written:** "public university records office and classroom, not a startup".
3. **Facet, data density:** "dense data tables for teachers: gradebook, attendance register".
4. **Facet, colour role:** "burgundy ink on a pale ground with a gold accent".
5. **Cross-industry:** "printed register with ruled rows and tabular figures".

### Evidence sets as captured (hand-picked, two sources and a shelf each)

| Set | 1 | 2 | Shelf |
| --- | --- | --- | --- |
| Public-institution service UI (queries 1 and 2) | **GOV.UK Design System**: task list, summary list, table, tag, tabs, service navigation, button, radios, file upload, error summary, notification banner, inset text, and its own documentation shell | **U.S. Web Design System**: bordered table, step indicator | gov.uk "Education and learning" browse page; legislation.gov.uk contents |
| The LMS category (query 1) | **Moodle 5.3** sandbox (Boost theme) | **MIT OpenCourseWare** course page | none captured |
| Data density (query 3) | **Wikipedia** (Vector 2022): the grading-scale tables in "Academic grading in the Philippines" | **Hacker News** front page | Lobsters |
| Print and books (query 5) | **Standard Ebooks** catalogue | no second source captured | none |

What each taught:

- **GOV.UK** (`study/refs/govuk-*.jpg`):
  - rows are separated by one 1px rule and 10px of padding (46 to 47px);
  - the status sits at the right edge;
  - "Completed" is plain text and only "Incomplete" is a tag;
  - tags are near-square (1px radius), dark text on a tint;
  - the current navigation item is a 4 or 5px bar and bold type;
  - on a phone the navigation is a button that says "Menu";
  - focus is a yellow ground with a black bar;
  - no component has a transition.
- **Wikipedia** (`wikipedia-grading-table-1440.jpg`): 16px text in 33px rows from 3.2px by 6.4px cell padding, a full
  1px grid, and a serif title at regular weight over a hairline.
- **Hacker News** (`hackernews-390.jpg`): 30 items on one and a half phone screens, with a two-line row (title, grey
  meta) and no icons at all.
- **Moodle and OCW** (`moodle-sandbox-1440.jpg`, `mit-ocw-1440.jpg`):
  - the category default is exactly today's Learn: white panels on `#F8F9FA` and `#F5F5F5`, an 8px radius and pill
    chips;
  - that makes them useful as the thing to leave behind;
  - OCW's text-only course menu and plain "Course Info" columns are the parts that agree with the other sets.
- **Standard Ebooks**: a page title over a 3px double rule.

### Master reference: GOV.UK Design System

It is the only source on the board that is itself a product UI system for a public institution:

- It is designed phone-first, for slow connections and old devices.
- It meets AA by construction.
- It has an anatomy for every part an LMS needs: lists of tasks with status, facts about one thing, tables, forms
  with errors, one question per page, confirmations.

Its skeleton is taken whole:

- spacing steps of 5, 10, 15, 20 and 30px;
- the 19px/25px body;
- the 641px breakpoint;
- rules instead of boxes;
- navigation without icons.

Overrides, each with its reason:

- **Faces and colours are ATLAS's** (DM Sans, Newsreader, burgundy, gold): the client's brand outranks a reference.
- **A compact tier** from Wikipedia for teacher matrices: the master has no dense table.
- **Tag radius 2px** rather than 1px, to match the November drafts.
- **Surfaces are the Almanac's slate stock and sheet**, not white.

### Borrows from outside the master (the "discovery" role)

1. **Standard Ebooks' 3px double rule** under the page title, in the brand colour. It is also ATLAS's own: the
   sign-in bookplate already carries a double rule in the brand colour (`BRAND.md`).
2. **USWDS's step-indicator segments** (8px bars, one per step) for quiz progress, with "Question 3 of 5" in words.
   Its circular counter was not taken.

## 4. The direction: Register

**In plain words:** Learn becomes a class register.

- Each screen is one ruled sheet on tinted stock.
- Work is listed as ruled rows, with the status word at the right edge of the row.
- Titles are set in Newsreader over a double rule, and figures in Newsreader's numerals.
- Burgundy is the colour of links, the current item and the one primary button; gold is the focus colour.
- There are no cards, no icon set, no pills and no motion.

**Considered and rejected: Course shelf.** This is the category's own look (Moodle, OCW, and today's Learn): each
class a card with a colour band or cover, a dashboard of panels, icon navigation. It was rejected because:

- it is what the audit and the slop lookups flag;
- it gives teachers the fewest rows per screen;
- it needs images and icons that cost bytes on a poor connection.

### Does it continue the Almanac?

It **continues** it. The November study (`2026-11-hallmark/README.md`) set:

- ruled rows and square corners;
- a sheet on slate stock under a 2px ink rule;
- sentence case and status as words;
- a text-only sidebar;
- a brand that derives from `--brand`.

Register keeps all of that and reuses its tokens, so home, document circulation and Learn are one system. It
**departs** in four places:

1. **Body text is DM Sans, not Newsreader.** The Almanac set body copy in the serif. Learn has dense tables and small
   phone text, where the sans reads better; Newsreader stays for titles.
2. **No IBM Plex Mono.** Measured in the browser, the bundled Newsreader has tabular figures by default: ten 1s and
   ten 8s are both 90.6px wide at 16px. The bundled DM Sans does not (49.9px against 97.3px). So figures are set in
   Newsreader and no third font is downloaded.
3. **Larger type and two densities.** The Almanac's body is 16px. The master's 19px is kept for students and parents,
   with a 33px compact tier for teachers.
4. **Gold becomes the focus colour** instead of a burgundy outline, because a ground-and-bar focus shows on every
   surface, including a burgundy button.

## 5. The system, facet by facet

- **Type.**
  - DM Sans: 19px/25px for rows, prose and inputs; 16px/20px for navigation and breadcrumbs; 16px/26px in compact
    matrices.
  - Newsreader: 36px/40px for the page title (27px/30px on phones) and 24px/30px for section headings.
  - Table headers are bold sentence case. Nothing is uppercase or tracked except the ATLAS wordmark.
  - Nothing is smaller than 16px. The root moves from 14px to 16px.
- **Colour roles, all from `--brand`.**
  - Brand `#5D0013` fills the primary button and draws the current-item bars and the title rule.
  - Brand text is `oklch(from var(--brand) min(l, 0.42) c h)`.
  - Brand wash (`#F5DAD9`) is the "To do" tag and today's cell.
  - Surfaces and text are the Almanac's tokens: stock `#C4CCD2`, sheet `#E5EAEF`, sheet 2 `#DBE0E5`, ink `#060E15`,
    muted `#3B434B`, rule `#A1A9AF`.
  - Three status pairs (done, wait, stop) and a neutral are dark text on a tint.
  - Gold `#C28618` is the focus ground and the rule in the lockup.
- **Spacing and density.** Steps of 5, 10, 15, 20, 30, 40 and 50px. Comfortable rows are 46px; compact rows are 33px.
  At 33px the gradebook shows about 12 students, where it shows 6 today.
- **Grid.**
  - A 64px top bar, a 260px side navigation and one sheet.
  - Reading and forms hold a 720px measure inside a 1,100px container; matrices use the full width.
  - One breakpoint, 641px.
- **Components.** Anatomy and CSS snippets are in `BRAND.json`.
  - **Lists:** task list (class work, to-do, to-grade, agenda), summary list (assignment, quiz and student facts),
    table, and compact matrix (gradebook, attendance, class list).
  - **Navigation:** service navigation (class sections) and tabs (calendar views).
  - **Controls:** buttons (primary, secondary, link) and fields.
  - **Messages:** error summary, notification banner in place of toasts, inset text, and one-sentence empty states.
  - **Other:** tag, and quiz progress segments.
- **Surfaces.**
  - Stock and sheet only, with square corners and no shadows.
  - A 2px rule across the top of a sheet, and 1px rules between rows.
  - A full grid only in matrices.
- **Icons.** None in navigation, rows, buttons or empty states. The glyphs that remain are listed and cited: the Menu
  triangle, the breadcrumb chevron, the em dash, the details marker, and the ring and square calendar marks.
- **Motion.** None on load and no transitions; the master's captured stylesheets contain none. A button moves 2px when
  pressed. Saving shows a banner in the page.
- **Voice.**
  - Sentence case, and commas instead of middle dots.
  - The date instead of a greeting.
  - A button named for what it does ("Hand in").
  - Status in words.

## 6. How a school's colour still works

A school sets `--brand` (and optionally its second colour, which takes gold's role), and nothing else changes. These
are all computed from it in OKLCH:

- the button fill, its darker hover and ledge, and the text on it;
- link text;
- the wash;
- the navigation bars and the title rule.

Tested with four other colours:

| Brand | Link text on sheet | Text on the primary button |
| --- | --- | --- |
| Burgundy `#5D0013` | 11.8:1 | 13.1:1 |
| Blue `#1D4ED8` | 7.5:1 | 6.2:1 |
| Green `#166534` | 6.6:1 | 6.6:1 |
| Teal `#0E7490` | 6.7:1 | 4.9:1 |
| Yellow `#F2B705` | 7.0:1 (text darkens to `#753F00`) | 10.7:1 (ink flips to dark) |

Two cautions for the build:

1. **Browser support.** Relative colour syntax needs Chrome and Edge 119, Safari 18 or Firefox 128. So each derived
   token needs a plain fallback, or the derivation runs in `shared/themes.js`, as `inkOn` and `readableOn` do today.
2. **Light brand colours.** A light brand such as the yellow is only 1.5:1 against the sheet as a fill. The navigation
   bars and title rule must use the brand-text shade, not the raw colour.

## 7. Accessibility

- **Contrast (measured).**
  - Ink on sheet 16.0:1.
  - Muted on sheet 8.3:1, and on stock 6.2:1.
  - Error text 6.0:1; tag pairs 7.8:1 to 8.5:1; ink on gold 6.2:1.
  - Dark mode: ink 15.2:1, muted 7.3:1.
  - The 1px rule is 2.0:1 against the sheet. That is acceptable for a separator but not for a control's edge, so
    inputs use a 2px ink border.
- **Focus.** Gold on the sheet is only 2.6:1, so the 4px ink bar under it is what makes focus visible. It must never
  be dropped.
- **Sizes.**
  - Body text is 19px, and nothing is under 16px.
  - Rows are 46px; radios are 40px inside a 44px target; the whole row of a task list is the link.
  - Compact 33px rows are for pointer use at 641px and wider only.
- **Colour is never the only signal.** Status is a word; calendar kinds are a word and a shape.
- **Phone.**
  - One column, with the sheet running edge to edge and 15px gutters.
  - Navigation and class sections open from a button that says what it is.
  - Buttons are full width.
  - Matrices scroll sideways with a fixed first column.
  - The calendar opens on the agenda.
  - A quiz shows one question per screen.
- **Slow connections.**
  - No icon sprites or images beyond the mark.
  - The two font families are already loaded by the sign-in page.
  - No skeleton animation; lists paint when their data arrives.
  - Failures show an error summary with "Try again".
  - The quiz draft must show what happens when the connection drops mid-attempt.

## 8. Specification check (skill step 5)

- **Citations.** Every value in `BRAND.json` names its source. Three values are this run's own decisions and are
  marked as such: the compact button size, the at-rest border of the gradebook's grade inputs, and the dagger.
- **Skeletons.** Every screen entry has a cited composition and a skeleton, and adopted devices carry trimmed
  snippets.
- **States.** Buttons carry default, hover, focus, active and disabled; fields carry error and disabled.
- **Open items:**
  - the breadcrumb chevron's values were not harvested;
  - Newsreader figures at 17px beside DM Sans 16px must be checked by eye in the first draft;
  - the board is unranked (see the top of this file).

## 9. Draft screens to build next

Each is a static page that opens from disk, at 1440 and 390, light and dark, using the demo's content.

1. **Student home, phone first.** This draft also proves the shell: top bar, side navigation and phone menu.
   - The date as the title.
   - The "Waiting on enrollment" banner for PE101 A.
   - To do: Quiz 1: Classes and objects; Exercise 2: Word counter.
   - Opening soon: Midterm examination.
   - Your classes: IT201 A and GE102 A, with progress as text.
   - Dates ahead, school news and class announcements.
   - States: loading, nothing due, error.
2. **Class page, IT201 A.**
   - The title block and the section navigation, with the phone section menu.
   - Two sections: Activities (four items, each in a different state) and Announcements (the stream: "Lab 1 moved to
     Room 204", "Welcome to Programming 2").
3. **Assignment and hand-in, Exercise 2: Word counter.**
   - The facts as a summary list, the instructions, the three fields, and Hand in.
   - States: validation error, handed in, scored with feedback (use Exercise 1: 18/20), overdue.
4. **Quiz, Quiz 1: Classes and objects.**
   - The start page, then one question with the progress segments and the time left, on a phone.
   - States: saved, connection lost, time up, result.
5. **Teacher gradebook, IT201 A.**
   - The compact matrix with ten students and four activities, the "to grade" cells, the not-officially-enrolled
     note, the final-grade inputs, and the three actions above the table.
   - States: unsaved, saved, and phone with a fixed first column.
   - Add the attendance sheet if time allows, since it shares the matrix.
6. **Parent overview and calendar.**
   - Lorna Reyes's two students (Carlo Reyes, Kevin Navarro) as summary lists with their links, and the read-only
     note.
   - December 2026 as an agenda on the phone and a month grid on desktop, with words and shapes in place of the six
     hues.

Building this into ATLAS would touch `lms/public/css/styles.css`, `lms/public/js/shell.js` and the portal views. Under
`CLAUDE.md` it would also touch, in the same commit, the student, teacher and parent guides, `whats-new.md` and their
screenshots. None of that is part of this stage.

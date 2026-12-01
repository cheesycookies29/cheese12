# ATLAS Learn drafts, December 2026: direction "Register"

Drafts only, for the owner to approve. Nothing in `lms/public`, `lms/server` or `lms/shared` was changed, and nothing
was committed. These are steps 6 and 7 (compose, verify) of Taste Engine's `taste-director`, built from
`../BRAND.json` and `../ANALYSIS.md`.

The reference board is still the hand-picked one described at the top of `ANALYSIS.md` (the account had no credits
for the engine's search). That question is still open and these drafts do not settle it.

## How to open them

Open `index.html` in this folder from disk. It lists the six screens and every state.

- Each screen is `<screen>/index.html`, a static page. It loads `tokens.css` and `base.css` from this folder, the
  fonts from `lms/public/fonts/` and the mark from `lms/public/img/brand/`, all by relative path. No CDN, no
  framework, no icon set. Keep the folder where it is, or those paths break.
- A state is chosen by the URL hash (`quiz/index.html#time-up`) or with the dark "Draft states" bar fixed at the foot
  of each page. The bar is draft chrome, not part of the design.
- Dark mode: `?theme=dark`, or the account name in the top bar (on a phone, the Menu), or the system setting.
- The pages need JavaScript for states, menus and the brand switch. Without it every state shows at once.

## The brand switch

`index.html` has a "Brand colour" list: burgundy `#5D0013`, blue `#1D4ED8`, green `#166534`, teal `#0E7490`,
yellow `#F2B705`. Choosing one adds `?brand=<hex>` to every link, and each draft sets `--brand` from it
(`student-home/index.html?brand=1D4ED8`; a name such as `?brand=teal` also works).

`tokens.css` derives everything else from `--brand` in OKLCH: the button fill, its hover and ledge, the text on it
(which flips to dark on a light colour), link text, the current bars, the title rule, the quiz segments and the To do
wash. Each derived token has a plain value first, so a browser without relative colour syntax shows burgundy.

Measured across the five colours in light and dark, on every screen: no text under 4.5:1 (3:1 for large text).

## The screens, their states, and what each proves

| Folder | Screen | States (hash) | What it proves |
| --- | --- | --- | --- |
| `student-home/` | Student home, Carlo Reyes | `default`, `menu` (phone menu open), `loading`, `empty` (nothing due), `error` | The shell: a 64px top bar of words, a text-only side navigation, a phone menu that opens in flow. The date is the title and the work leads. |
| `class-page/` | IT201 A, Computer Programming 2 | `default` (Activities), `announcements`, `sections` (phone section menu open), `loading`, `empty`, `error` | Class sections as a text row with one bar; on a phone all six are reachable from one button. Four activities in four states with one tag kind. The stream as a ruled list. |
| `assignment/` | Exercise 2: Word counter | `default`, `error`, `handed-in`, `scored` (Exercise 1, 18/20), `overdue` (Exercise 1), `loading` | Facts as a summary list; one column; the native file input; an error summary linked to its field; a banner instead of a toast. |
| `quiz/` | Quiz 1: Classes and objects | `default` (start page), `question`, `saved`, `offline`, `time-up`, `result` | One question per screen, progress in words and segments, the time left as a plain line, and what a student is told when the connection drops or the time runs out. |
| `gradebook/` | Teacher gradebook, IT201 A | `default`, `unsaved`, `saved`, `attendance`, `loading` | The compact register: all ten students and Save visible at 1440 by 900 (today: six, with Save below them). The attendance sheet on the same matrix. On a phone the first column stays fixed. |
| `parent-calendar/` | Lorna Reyes's students, and December 2026 | `default` (overview), `past-due`, `empty` (no student linked), `calendar` (month; agenda on a phone), `list` | Stat cards become summary lists with a link per row. A calendar where kind is a word and a shape, never one of six hues. |

Renders: `<screen>/render-1440.png` and `render-390.png`, `overview-1440.png` (all six), and more in `renders/`
(dark mode, the other four brand colours, extra states). Evidence pairs are in `../study/pairs/`: 21 `ref-*.jpg`
(the reference beside the built part) and 15 `before-after-*.jpg` (today's Learn beside the draft).

## Slop verdicts (`lookup_slop`, after composing each screen)

The rubric is written for marketing pages, so most matches are loose. Nothing was flagged above 0.67.

| Screen | Closest dimension (similarity) | Verdict |
| --- | --- | --- |
| Student home | Side-tab accent border (0.65), nav alignment (0.64) | **Stands.** The only one-sided bars are the current navigation item and the notification banner's full border, both the master's anatomy; no card carries a stripe. The top bar is "logo left, links right", which is the master's own header. |
| Class page | Nav alignment (0.66), section layouts (0.66) | **Stands.** The section row sits on the content's own left edge under the title, as in the master. |
| Assignment | Contact form (0.65), sign-up (0.64) | **Stands, with a note.** The tool calls a single column of equal fields "template". Here the field widths are equal because all three take free text; the master's question pages are one column by design. |
| Quiz | No real match (0.38 at most) | **Confirmed.** |
| Gradebook | Side-tab accent border (0.54), grid (0.54) | **Reworked.** The first build stacked two grey-barred notes above the table. One became plain text, and both moved under the table (see defects). |
| Parent and calendar | Side-tab accent border (0.63), grid (0.62) | **Stands.** One inset note on the page; the calendar's meaning does not depend on hue. |

## Defects found in verify, and fixed

1. **Gradebook below the fold.** Two notes pushed the first student row to y=824 at 1440 by 900: two students
   visible, worse than today. The notes now sit under the table as its footnotes; the first row is at y=559 and all
   ten show. This departs from the skeleton in `BRAND.json`, which puts them above.
2. **Compact row was 35px, not 33px.** Newsreader figures and the input stretched the row. Fixed; measured 33px.
3. **State hash collided with an element id** (`#sections`), so the phone page scrolled past its own title. Renamed.
4. **Tags wrapped to two lines on a phone** ("To / do"). Tags and short statuses no longer wrap.
5. **Figures sat higher than the names beside them** in tables. Cells now align on the baseline.
6. **"to grade" was set in the serif** inside figure cells. Tags always use DM Sans now.
7. **Breadcrumb chevron started a wrapped line** at 390. It now follows its item.
8. **Summary list value column was squeezed** when only some rows had a link. Fixed with the master's own filler cell.
9. **The scrolling table region had no visible focus.** It now takes the gold outline with an ink edge.
10. **Phone gradebook rows were about 100px** because the student number wrapped under the name. The number is
    hidden under 641px.

Final pass: 252 page, state, width, theme and brand combinations checked by script for overflow, clipped text, text
under 16px and contrast: no findings. Every focusable control on seven screens, light and dark, shows the gold
focus. Value gate: every hex, font size and radius in the CSS and pages is in `BRAND.json`. Each screen's DOM was
checked against its skeleton.

## Where the drafts depart from BRAND.json

- **Gradebook notes under the matrix**, not above (defect 1).
- **Breadcrumb chevron**: `BRAND.json` left its values open. Used a 7px box with a 1px top and right border, turned
  45 degrees, as GOV.UK's public stylesheet does. It is not in the captured CSS.
- **Bars, title rule and current quiz segment use the brand-text shade**, not the raw colour, as `ANALYSIS.md`
  section 6 asks. For burgundy the two are the same.
- **Dark mode tag pairs** swap each light pair (tint as text, dark shade as ground). `BRAND.json` gives no dark tags.
- **The double rule's source is centred** (Standard Ebooks). Only the rule was borrowed; the left alignment is the
  master's.
- **"2 unsaved final grades"**, not 3: only two students in the demo have a running percentage to fill from.

## Open questions for the owner

1. **The reference board.** Accept the hand-picked board, or top up credits and rerun the five queries first?
2. **Final-grade inputs.** At rest they have a 1px rule edge, 2.0:1 against the sheet (the decision recorded in
   `BRAND.json`, so ten inputs do not read as ten boxes). That is under the 3:1 expected of a control's edge.
   Keep, or darken to the muted grey?
3. **Connection lost in a quiz.** The draft says answers are "saved on this phone and will be sent when you are back
   online". Today's Learn does not do that. Build it, or change the message to an error with "Try again"?
4. **Term dates in the calendar** are underlined plain text, as specified. They can be mistaken for links. Keep?
5. **Phone gradebook** hides the student number to keep rows short. Acceptable?
6. **Attendance** shows past days as words, with only "Absent" as a tag, and today's mark as four radios in the row.
   Today's letter chips (P, L, A, E) are gone. Is that the right trade for a class of 40?
7. **The home page's dates column** needs a sheet 1,000px wide; below that it drops under "Your classes".
8. **Gold as the focus colour** replaces the burgundy outline used in the November drafts. One system should win.

## Not built

- The quiz states "not open yet" and "no attempts left" (listed in `BRAND.json`, not in `ANALYSIS.md` section 9).
- The calendar's Week view (the tab is drawn; it does not switch).
- The teacher and parent home pages, enrollment, schedule, grades, news: outside the six screens.
- No `prefers-color-scheme` fallback without JavaScript; the page's script sets the theme.
- The pages were generated by a throwaway script that is not kept here; they are plain HTML and can be edited by hand.

## What building this into ATLAS would change

- **Files:** `lms/public/css/styles.css` (tokens, the root size from 14px to 16px, every component),
  `lms/public/js/shell.js` (top bar, side navigation, phone menu, the shared empty state and toasts),
  the Learn portal views (home, class, assignment, quiz, gradebook, attendance, parent, calendar), and
  `lms/shared/themes.js` if the colour derivation is to run in script for older browsers.
- **Guides, in the same commit** (`CLAUDE.md`): the student, teacher and parent guides in `lms/docs/guides/`, and a
  line in `whats-new.md`. Labels change: "My classes" tabs become a section row, toasts become banners, the calendar
  legend loses its colours, the gradebook's notes move.
- **Screenshots:** every Learn screenshot listed in `lms/docs/guides/screenshots.json` would be retaken
  (`cd lms && npm run guides:screenshots`), and `npm test` must pass.
- **Other ATLAS apps** share `styles.css` and `shell.js`, so the shell change reaches Admin, Academic, People and
  Finance. Decide whether Learn goes first behind its own stylesheet, or all at once.

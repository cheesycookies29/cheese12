# MAPPING: CORE icon names → Phosphor Icons 2.1.1

Draft for CORE (`public/js/icons.js`). `icon(name, size)` and `iconSvg(name, size)` keep their signatures and
every one of CORE's 114 names still works. Source of truth: the `MAP` table in `icons.js` (copy at
`icons-opus/icons.js`); this file explains it.

**Coverage: 112 of 114 names map to a Phosphor icon** (107 clean, 5 partial: `smilePlus`, `divider`,
`toggles`, and `help`/`quiz` sharing one glyph as they nearly did before). **2 have no match** (`rowDelete`,
`colDelete`); they keep CORE's own drawing, redrawn on Phosphor's 256 grid at Phosphor's 1.5 px line so they
sit with the rest of the table toolbar. An unknown name still falls back to `file`, as before.

- **Weight.** `regular` = Phosphor Regular, always one colour (text formatting, arrows, carets, close/add,
  download/upload, search). `duotone` = Phosphor Duotone: the same outline plus a light layer
  (`class="ic-t"`). The layer is **invisible by default**, so a duotone icon in a button, menu, toolbar or
  sidebar looks exactly like Regular; it appears only where `styles.css` ("Icon colour") turns it on.
- **Calls** = direct `icon('name')` calls in `public/js` today (names used through tables such as module
  `glyph`, `PROJECT_ICONS`, `FAMILY` are not counted, so a blank does not mean unused).

| CORE name | Phosphor icon | Weight | Calls | Note |
|---|---|---|---|---|
| `bold` | `text-b` | regular |  |  |
| `italic` | `text-italic` | regular |  |  |
| `strike` | `text-strikethrough` | regular |  |  |
| `heading` | `text-h` | regular |  |  |
| `listBullet` | `list-bullets` | regular |  |  |
| `listNumber` | `list-numbers` | regular |  |  |
| `quote` | `quotes` | duotone |  |  |
| `codeBlock` | `terminal-window` | duotone |  | terminal-window (framed block); Phosphor's code-block reads poorly at 16 px. |
| `undo` | `arrow-u-up-left` | regular | 6 | arrow-u-up-left (a hooked arrow, like CORE's). |
| `redo` | `arrow-u-up-right` | regular |  |  |
| `checkSquare` | `check-square` | duotone | 1 |  |
| `rowAbove` | `rows-plus-top` | regular |  |  |
| `rowBelow` | `rows-plus-bottom` | regular |  |  |
| `colLeft` | `columns-plus-left` | regular |  |  |
| `colRight` | `columns-plus-right` | regular |  |  |
| `rowDelete` | — | CORE own |  | **No match** (Phosphor has rows-plus-* but no rows-minus). Kept CORE's own drawing, redrawn on Phosphor's grid at its 1.5 line weight. |
| `colDelete` | — | CORE own |  | **No match**, as rowDelete: CORE's own drawing kept. |
| `more` | `dots-three` | regular | 7 |  |
| `divider` | `minus` | regular |  | Partial: a plain rule; CORE's had two faint lines beside it. |
| `home` | `house` | duotone | 2 |  |
| `book` | `book-open` | duotone | 1 |  |
| `cap` | `graduation-cap` | duotone |  |  |
| `clipboard` | `clipboard-text` | duotone | 3 |  |
| `calendar` | `calendar-blank` | duotone | 10 | calendar-blank: CORE's had no dots. |
| `clock` | `clock` | duotone | 13 |  |
| `chart` | `chart-bar` | duotone | 3 |  |
| `megaphone` | `megaphone` | duotone |  |  |
| `news` | `newspaper` | duotone |  |  |
| `folder` | `folder-simple` | duotone | 9 | folder-simple: the plain folder's duotone layer is only the tab, so it looked empty in colour. |
| `file` | `file-text` | duotone | 11 | file-text: the generic document. Kinds of file now use the new file* names below. |
| `link` | `link` | duotone | 13 |  |
| `video` | `video-camera` | duotone |  |  |
| `image` | `image` | duotone | 3 |  |
| `music` | `music-notes` | duotone |  |  |
| `table` | `table` | duotone | 3 | table: grid of cells. In file lists, spreadsheets now use fileXls. |
| `slides` | `presentation` | duotone |  | presentation (easel). |
| `quiz` | `question` | duotone |  | Same glyph as help. |
| `task` | `check-square-offset` | duotone | 1 | check-square-offset (checkSquare is the editor's to-do list). |
| `users` | `users` | duotone | 18 | users (two people); users-three was too busy at 18-20 px. |
| `user` | `user` | duotone | 11 |  |
| `check` | `check` | regular | 17 |  |
| `checkCircle` | `check-circle` | duotone | 13 |  |
| `circle` | `circle` | regular |  |  |
| `x` | `x` | regular | 15 |  |
| `plus` | `plus` | regular | 17 |  |
| `edit` | `pencil-simple` | duotone | 23 |  |
| `trash` | `trash` | duotone | 23 |  |
| `up` | `arrow-up` | regular | 5 |  |
| `down` | `arrow-down` | regular | 4 |  |
| `chevronDown` | `caret-down` | regular | 6 |  |
| `chevronRight` | `caret-right` | regular | 28 |  |
| `chevronLeft` | `caret-left` | regular | 7 |  |
| `menu` | `list` | regular |  | list (three lines). |
| `help` | `question` | duotone | 7 | Same glyph as quiz (CORE's two were near-identical too). |
| `moon` | `moon` | duotone |  |  |
| `sun` | `sun` | duotone |  |  |
| `logout` | `sign-out` | regular | 2 |  |
| `briefcase` | `briefcase` | duotone | 2 |  |
| `key` | `key` | duotone | 5 |  |
| `settings` | `gear-six` | duotone | 14 |  |
| `toggles` | `toggle-right` | duotone | 4 | Partial: one switch instead of CORE's two (Event control, Tools heading). |
| `layers` | `stack` | duotone | 13 | stack (Projects). |
| `building` | `buildings` | duotone | 3 |  |
| `grid` | `squares-four` | duotone | 10 |  |
| `wallet` | `wallet` | duotone |  |  |
| `lock` | `lock-simple` | duotone | 42 | lock-simple; used 42 times, mostly 11-12 px badges, where the simple body reads best. |
| `inbox` | `tray` | duotone | 9 |  |
| `bell` | `bell` | duotone | 2 |  |
| `bellOff` | `bell-slash` | duotone | 1 |  |
| `userPlus` | `user-plus` | duotone | 2 |  |
| `cloud` | `cloud` | duotone |  |  |
| `database` | `database` | duotone | 2 |  |
| `shield` | `shield-check` | duotone | 13 | shield-check: CORE uses it for security settings. |
| `external` | `arrow-square-out` | regular | 2 |  |
| `download` | `download-simple` | regular | 28 |  |
| `copy` | `copy` | duotone | 6 |  |
| `upload` | `upload-simple` | regular | 21 |  |
| `heart` | `heart` | duotone |  |  |
| `thumb` | `thumbs-up` | duotone |  |  |
| `party` | `confetti` | duotone | 3 | confetti (Corp Comm YEP tool). |
| `comment` | `chat-centered` | duotone | 5 | chat-centered: same bubble shape as CORE's. |
| `pin` | `push-pin` | duotone |  |  |
| `mapPin` | `map-pin` | duotone | 4 |  |
| `mail` | `envelope-simple` | duotone | 5 |  |
| `search` | `magnifying-glass` | regular | 9 |  |
| `camera` | `camera` | duotone | 6 |  |
| `flashlight` | `flashlight` | duotone | 1 |  |
| `play` | `play-circle` | duotone |  |  |
| `flag` | `flag` | duotone | 14 |  |
| `sparkle` | `sparkle` | duotone | 1 |  |
| `laptop` | `laptop` | duotone | 1 |  |
| `box` | `package` | duotone |  | package (archive/stock). |
| `ticket` | `ticket` | duotone | 3 |  |
| `receipt` | `receipt` | duotone |  |  |
| `headset` | `headset` | duotone |  |  |
| `code` | `code` | duotone | 1 |  |
| `smilePlus` | `smiley` | duotone | 2 | **Partial**: Phosphor has no smiley-plus; plain smiley (the button's label still says "Add a reaction"). |
| `reply` | `arrow-bend-up-left` | regular | 1 |  |
| `message` | `chat-centered-text` | duotone | 1 | chat-centered-text: the comment bubble with lines, so the two differ. |
| `activity` | `pulse` | regular | 6 |  |
| `filePdf` | `file-pdf` | duotone | 1 |  |
| `rotateCw` | `arrow-clockwise` | regular | 3 |  |
| `rotateCcw` | `arrow-counter-clockwise` | regular | 2 |  |
| `square` | `square` | regular |  |  |
| `pen` | `signature` | regular | 1 | signature (PDF Studio "Signed"). |
| `repeat` | `repeat` | regular | 9 |  |
| `bolt` | `lightning` | duotone | 4 | lightning (automation rules). |
| `alert` | `warning` | duotone | 42 | warning (triangle). |
| `dashboard` | `layout` | duotone |  | layout (panels); squares-four is already grid. |
| `paperclip` | `paperclip` | regular | 7 |  |
| `eye` | `eye` | duotone | 10 |  |
| `star` | `star` | duotone | 6 |  |
| `gauge` | `gauge` | duotone |  | gauge (C-suite). |
| `grip` | `dots-six-vertical` | regular | 1 | dots-six-vertical (drag handle). |

## New names (additive)

Kinds of file, with the kind **written on the icon** (PDF, DOC, XLS, PPT, ZIP…), so a file is never told
apart by colour alone (colour-blind safe). Phosphor has them; CORE used generic `file`/`table`/`slides`.

| New name | Phosphor icon | Weight | Calls | Used by (in the draft) |
|---|---|---|---|---|
| `fileDoc` | `file-doc` | duotone | new | Forms (Word), Chat, Documents, share page |
| `fileXls` | `file-xls` | duotone | new | Forms (spreadsheets), Chat, Documents, share page |
| `filePpt` | `file-ppt` | duotone | new | Forms (slides), Chat, Documents, share page |
| `fileZip` | `file-zip` | duotone | new | Forms (ZIP), Chat, Documents, share page |
| `fileImage` | `file-image` | duotone | new | Forms (pictures), Chat, Documents, share page |
| `fileVideo` | `file-video` | duotone | new | Chat, Documents, share page |
| `fileAudio` | `file-audio` | duotone | new | Chat, Documents, share page |
| `fileTxt` | `file-txt` | duotone | new | Chat, Documents |
| `fileCsv` | `file-csv` | duotone | new | share page |

`filePdf` (existing name) is `file-pdf`. `CATEGORY_ICON` in `icons.js` now points at these names.

## Where colour is used (styles.css, "Icon colour")

| Place | Line | Light layer |
|---|---|---|
| Module tiles on the soft brand tint (CORE home cards and compact, module switcher, admin tiles, Modules table, access lists, notification module badges) | `--brand-text` (as today) | `--accent` (gold), 88 % on the surface; 62 % in dark mode, with a lighter line so the outline still leads |
| Solid brand tiles (the module in the sidebar header, the open module in the switcher, admin panel cards) | white | `--accent` |
| Tiles in a colour of their own (C-suite gold, Integrations, Tools/PDF Studio, project icons) | white | white at 32 % |
| Off, locked, coming soon | grey | the line colour at 16 % |
| Kinds of file (Forms & downloads, Chat attachments, Documents, share page, task files) | the kind's colour (PDF red, Word blue, Excel/CSV green, PowerPoint orange, picture violet, ZIP amber, video pink, audio teal, text grey; the same hues Documents already uses) | the kind's colour at 30 % on the surface; box tinted 9 % (18 % dark) |
| Sidebar: the page you are on | `--brand-text` (as today) | the line colour at 18 % |
| Pinned/favourite stars | as today | filled with the line colour (replaces the old `fill: currentColor` trick, which does nothing on Phosphor's filled outlines) |
| Everything else: toolbars (rich text editor, PDF Studio), buttons, menus, tabs, badges, the sidebar, chat thread avatars | `currentColor` (as today) | hidden |

Because both colours are CSS variables (`--brand`, `--accent`), a company that changes its colours under
Admin panel → Settings & branding gets icons in its own colours with no other change.

## View changes in the draft (copy only)

To show the file-type icons, five lookup tables were pointed at the new names: `forms.js` (`KIND`),
`chat.js` (`FILE_ICON`), `share.js` (`FAMILY_ICON`), `views/documents.js` (`FAMILY`), `icons.js`
(`CATEGORY_ICON`). Not yet changed (follow-up): task/CRM attachment thumbnails in `projects.js` (line ~376)
and `crm.js` (`iconFor`, line ~1044), which still use `image`/`table`/`file`.

`test/integrations.test.js` greps the source of `icons.js` for `\n  mail: '`; the new table format needs a
one-line change to that regular expression (done in the copy). The copy passes all 810 tests (`npm test`).

# CORE icon name → Phosphor icon

Pack: Phosphor Icons 2.1.1 (@phosphor-icons/core, MIT). "duotone" = assets/duotone/<name>-duotone.svg; "regular" = assets/regular/<name>.svg (icons that are only ever drawn in one colour: arrows, ticks, text formatting; the duotone arrows outline a filled arrowhead that reads as a play triangle when the tone is hidden).

Generated from tools/map.mjs; the same table is the `P` object in icons.js.

## Summary

- CORE names: 114
- Mapped to a Phosphor icon: 111 (106 direct, 5 with a note below)
- No good match, CORE's own drawing kept: 3 (rowDelete, colDelete, divider)
- New names added for file types: 8

## Names with no good match, or a substitute

| CORE name | Used | Why |
|---|---|---|
| rowDelete | CORE's own drawing | Phosphor has no "delete row" icon; CORE's own drawing is kept (redrawn at Phosphor's line weight). |
| colDelete | CORE's own drawing | Phosphor has no "delete column" icon; CORE's own drawing is kept. |
| divider | CORE's own drawing | Phosphor has no horizontal-rule icon (only "minus"); CORE's own drawing is kept. |
| quiz | question | Same glyph as "help" (CORE also draws both as a question mark in a circle). |
| task | list-checks | CORE draws a checked box; a checklist reads as "tasks" and stays distinct from checkSquare. |
| toggles | sliders-horizontal | CORE draws two switches; Phosphor's sliders mean the same ("options"). |
| smilePlus | smiley | Phosphor has no "add reaction" icon; the plain smiley is used (the button's tooltip says "Add reaction"). |
| message | chat-text | CORE draws the same bubble as "comment"; chat-text tells the two apart. |

## Full table

| CORE name | Phosphor icon | Weight |
|---|---|---|
| bold | text-b | regular |
| italic | text-italic | regular |
| strike | text-strikethrough | regular |
| heading | text-h | regular |
| listBullet | list-bullets | regular |
| listNumber | list-numbers | regular |
| quote | quotes | regular |
| codeBlock | code-block | duotone |
| undo | arrow-u-up-left | regular |
| redo | arrow-u-up-right | regular |
| checkSquare | check-square | duotone |
| rowAbove | rows-plus-top | duotone |
| rowBelow | rows-plus-bottom | duotone |
| colLeft | columns-plus-left | duotone |
| colRight | columns-plus-right | duotone |
| rowDelete | (own drawing) | CORE outline, 1.6px |
| colDelete | (own drawing) | CORE outline, 1.6px |
| more | dots-three | regular |
| divider | (own drawing) | CORE outline, 1.6px |
| home | house | duotone |
| book | book-open | duotone |
| cap | graduation-cap | duotone |
| clipboard | clipboard-text | duotone |
| calendar | calendar-blank | duotone |
| clock | clock | duotone |
| chart | chart-bar | duotone |
| megaphone | megaphone | duotone |
| news | newspaper | duotone |
| folder | folder | duotone |
| file | file | duotone |
| link | link | duotone |
| video | video-camera | duotone |
| image | image | duotone |
| music | music-notes | duotone |
| table | table | duotone |
| slides | presentation | duotone |
| quiz | question | duotone |
| task | list-checks | duotone |
| users | users | duotone |
| user | user | duotone |
| check | check | regular |
| checkCircle | check-circle | duotone |
| circle | circle | duotone |
| x | x | regular |
| plus | plus | regular |
| edit | pencil-simple | duotone |
| trash | trash | duotone |
| up | arrow-up | regular |
| down | arrow-down | regular |
| chevronDown | caret-down | regular |
| chevronRight | caret-right | regular |
| chevronLeft | caret-left | regular |
| menu | list | regular |
| help | question | duotone |
| moon | moon | duotone |
| sun | sun | duotone |
| logout | sign-out | regular |
| briefcase | briefcase | duotone |
| key | key | duotone |
| settings | gear | duotone |
| toggles | sliders-horizontal | duotone |
| layers | stack | duotone |
| building | buildings | duotone |
| grid | squares-four | duotone |
| wallet | wallet | duotone |
| lock | lock | duotone |
| inbox | tray | duotone |
| bell | bell | duotone |
| bellOff | bell-slash | duotone |
| userPlus | user-plus | duotone |
| cloud | cloud | duotone |
| database | database | duotone |
| shield | shield | duotone |
| external | arrow-square-out | regular |
| download | download-simple | regular |
| copy | copy | duotone |
| upload | upload-simple | regular |
| heart | heart | duotone |
| thumb | thumbs-up | duotone |
| party | confetti | duotone |
| comment | chat | duotone |
| pin | push-pin | duotone |
| mapPin | map-pin | duotone |
| mail | envelope-simple | duotone |
| search | magnifying-glass | duotone |
| camera | camera | duotone |
| flashlight | flashlight | duotone |
| play | play-circle | duotone |
| flag | flag | duotone |
| sparkle | sparkle | duotone |
| laptop | laptop | duotone |
| box | package | duotone |
| ticket | ticket | duotone |
| receipt | receipt | duotone |
| headset | headset | duotone |
| code | code | duotone |
| smilePlus | smiley | duotone |
| reply | arrow-bend-up-left | regular |
| message | chat-text | duotone |
| activity | pulse | duotone |
| filePdf | file-pdf | duotone |
| rotateCw | arrow-clockwise | regular |
| rotateCcw | arrow-counter-clockwise | regular |
| square | square | duotone |
| pen | pen-nib | duotone |
| repeat | repeat | regular |
| bolt | lightning | duotone |
| alert | warning | duotone |
| dashboard | layout | duotone |
| paperclip | paperclip | duotone |
| eye | eye | duotone |
| star | star | duotone |
| gauge | gauge | duotone |
| grip | dots-six-vertical | regular |

## New names (file types)

Added so each file type has its own shape and colour. In the app copy the file-type tables of four views point at them (public/js/views/forms.js KIND, public/js/views/documents.js FAMILY, public/js/chat.js FILE_ICON, public/js/share.js FAMILY_ICON) and CATEGORY_ICON in icons.js. The old names (file, table, slides, image, video, music, box) still work.

| New name | Phosphor icon | Colour (light / dark) |
|---|---|---|
| fileDoc | file-doc | #1d4ed8 / #93c5fd |
| fileXls | file-xls | #15803d / #86efac |
| filePpt | file-ppt | #c2410c / #fdba74 |
| fileImage | file-image | #7e22ce / #d8b4fe |
| fileVideo | file-video | #be185d / #f9a8d4 |
| fileAudio | file-audio | #0e7490 / #67e8f9 |
| fileZip | file-zip | #a16207 / #fcd34d |
| fileText | file-text | #1d4ed8 / #93c5fd |
| filePdf (existing name) | file-pdf | #b91c1c / #fca5a5 |

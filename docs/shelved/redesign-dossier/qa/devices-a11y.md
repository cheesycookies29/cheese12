# Dossier QA: phones, tablets and screen readers (tester 3)

2 December 2026. Branch `draft/dossier`, own server on port 45403 with demo data, company look Dossier. Nothing changed in the worktree or main checkout. (Saved by the lead from the tester's hand-back; the tester's tool could not write this file.) Paths are relative to this folder.

**Method:** Playwright Chromium device emulation with touch (iPhone SE 320, Galaxy S8 360, iPhone 13 390, Pixel 7 412, iPhone 15 Pro Max 430, iPad Mini 768/1024, iPad Air 820/1180, 1024 laptop, 200 % and 400 % zoom, 1440). 42 screens × 12 settings light, 3 dark, Classic on the same registers: 630 Dossier checks (`sweep.cjs`, `sweep/`). Targeted probes `probe-*.cjs`; ARIA snapshots in `probe/sr/`. Limits: no WebKit/VoiceOver/TalkBack; on-screen keyboard simulated; pale brand stored directly (Settings refuses it).

**Counts:** Blocker 0, High 2, Medium 5, Low 7. Made worse by Dossier: D-1, D-2, D-3, D-5, D-6, D-7.

| ID | Sev | Screen | Device | Actual (expected) | Screenshot | WCAG |
|---|---|---|---|---|---|---|
| D-1 | High | Top bar, every page | ≤960 px | `dossier.css` hides `#help-btn` and nothing replaces it; Help unreachable from inside CORE (Classic shows ?) | findings/D-1-help-missing-on-phone.jpg | 3.2.6 |
| D-2 | Medium | Queue rows, Clock in/out, register buttons | Touch | `.btn` 38 px and `.btn.sm` 32 px override Classic touch sizes: queue Approve/Open 75×32, 4 px apart (Classic 104×44); Clock out 42 (48); register primaries 39 (44); checkboxes 18 (22). Still ≥24 px | findings/D-2-touch-targets-shrunk.jpg | 2.5.5 |
| D-3 | Medium | Dossiers | 400 % zoom, phone landscape, 200 % | Top bar + Sections bar = 111 px, 55 % of view at 400 % (Classic 48 px); no `scroll-padding-top`, so Shift+Tab hides focused links under the bars | findings/D-3-sticky-bars-400pct-landscape.jpg | 1.4.10, 2.4.11 |
| D-4 | Medium | Queue, Needs you, Pin, search, side links | Keyboard/SR | After countdown, Return-with-remarks submit and Pin, focus drops to body; search Enter leaves focus in empty box; page title never changes (Classic too) | findings/D-4-focus-lost-after-countdown.jpg | 2.4.3, 2.4.2 |
| D-5 | Medium | Every page | Desktop keyboard | No skip link (Classic neither); 40 Tabs to HR list content vs 27 in Classic | findings/D-5-no-skip-link.jpg | 2.4.1 |
| D-6 | Medium | Icon rail | 961–1199 px | "Pin a dossier…" wraps a word per line in the 68 px rail; Previewing button clipped; duplicate unlabelled icons; Queue count hidden | findings/D-6-icon-rail-1024.jpg | 1.3.1, 2.4.6 |
| D-7 | Low | Dossier title | 320 px, 400 % | No `overflow-wrap`; long word clipped at the right edge; name fills the first screen | findings/D-7-long-name-clipped-320.jpg | 1.4.10 |
| D-8 | Low | Phone search | ≤960 px | Open search covers the top bar; Escape only empties it; tap outside sends focus to body; no `aria-expanded` | findings/D-8-search-overlay-after-escape.jpg | 2.1.1, 4.1.2 |
| D-9 | Low | Pin button | SR | `aria-pressed=""` (invalid) before pinning | findings/D-6-icon-rail-1024.jpg | 4.1.2 |
| D-10 | Low | Brand-coloured links/text | Pale brand #f4e7b5 | Surfaces get dark ink, but brand-coloured links/text are 1.24:1. Settings refuses such colours, so only old/imported data | findings/D-10-pale-brand-links.jpg | 1.4.3 |
| D-11 | Low | Drawer | Phones, iPad portrait | Not modal for screen readers (main not inert, no `aria-modal`); focus goes to first link not current page; after rotation reopens with `aria-expanded=false`. Shared with Classic | findings/D-11-drawer-not-modal.jpg | 1.3.2, 2.4.3, 4.1.2 |
| D-12 | Low | Side column, breadcrumbs | SR | No `aria-current`; two links named "Projects"; "Queue 2"; title never changes. Mostly shared with Classic | probe/sr/dossier-desktop-person.yaml | 1.3.1, 2.4.4 |
| D-13 | Low | Search results, directories | All | Raw status "in_stock"; "₱6.9M" read as "6.9 M" | findings/D-13-search-raw-status.jpg | 1.3.1 |
| D-14 | High (also Classic) | Chat `/chat/` | Every phone | List column 633 px in a 390 px screen; New chat off-screen and unreachable | findings/D-14-chat-new-chat-offscreen.jpg | 1.4.10 |

## Passes
No sideways scroll in all 630 checks, light and dark, no page errors; long names and ₱1,234,567,890.55 fit at 320 px. 0 text below AA in 54 views (and 23 with a mid gold brand); field borders ≥3:1; focus ring 2 px, 6–17:1. Focus visible on all 73 stops of a long dossier, no traps; Ctrl K/⌘K and / open search (combobox with arrows); sections open with Enter/Space; approval dialog traps Tab and returns focus. Queue buttons named after their request; role=status announces Approve/Undo. lang="en", named landmarks, one h1, no skipped headings, sections announce open/closed, locked sections and counts spoken in words, decorative icons hidden, no unnamed controls or duplicate ids. 2.5.8 passes on 10 screens; fields 16 px (no iOS zoom); simulated keyboard keeps fields visible; rotation and reduced motion fine.

## Noticed outside this lane
- IT can't find Juan in search and its People directory says "No one matches", yet Juan is in IT's queue and an equipment holder.
- With no position, a dossier sentence starts lower case: "in Sales. Reports to …".
- A browser that previewed Dossier keeps "Previewing Dossier…" after the company look is already Dossier.

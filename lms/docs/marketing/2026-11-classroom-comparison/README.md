# ATLAS Learn vs Google Classroom: comparison briefing

A seven-page A4 briefing for decision-makers at a Philippine state university. **As of 30 November 2026.**

| File | What it is |
| --- | --- |
| `content.md` | The source text: final wording. Change the wording here first. |
| `atlas-vs-google-classroom.html` | The designed briefing. One file: the fonts (DM Sans, Newsreader) and the ATLAS logo are embedded, and it loads nothing from outside. |
| `atlas-vs-google-classroom.pdf` | The HTML printed to A4, ready to send or print. |
| `build-pdf.js` | Prints the HTML to the PDF. |

## Rebuild the PDF

```
node build-pdf.js
```

It needs Playwright with Chromium and nothing else. The HTML is seven fixed A4 pages, so after changing text, open the PDF and check that no page overflows. The same wording is in `content.md` and in the HTML; change both.

## Where the facts come from

- **Google Classroom:** Google's own pages, listed with their addresses on the last page (Sources) and in `content.md`, opened 30 November 2026. Prices are Google's US list prices. Google's pages disagree on a few edition gates; the help pages are used where they differ.
- **ATLAS Learn:** checked against the ATLAS code and Help guides on 30 November 2026.
- The small square in each cell of the At a glance table (built in; partly, or with limits; not available) is our reading of that cell's text, added for scanning. The cell text is the source wording.

Google Classroom is named in text only; the briefing uses no Google logos or colours.

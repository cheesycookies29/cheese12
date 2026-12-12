---
id: pdf-studio
title: Making PDFs with PDF Studio
summary: For the school's employees: turn Word, Excel, PowerPoint, OpenDocument, text, CSV and pictures into PDF, put PDFs together, arrange, turn and remove pages, change and add text, draw and paint on pages with an eyedropper for colours, edit pictures, sign, and export with page numbers, a header, a footer or a watermark; export as PDF, Word, OpenDocument, Rich Text, a web page, Markdown, text, Excel, CSV or pictures of the pages; check that a signed PDF is unchanged.
roles: admin, registrar, dean, teacher, hr, payroll, accountant, budget, cashier, supply, approver, staff
apps: tools, home
order: 15
---

## Before you start

**PDF Studio** is in **ATLAS Tools**: open it from its card under **Tools** on the ATLAS home page (**Open PDF Studio**), or from the **Systems** menu (the grid in the top bar) in any system. It is for the school's employees (teachers, registrars, deans, HR, payroll, Finance offices and staff) and administrators. An administrator chooses which account types may use it, under **Admin panel → Home page & systems → Tools**; students and parents get it only if the school switches it on for them.

Beside PDF Studio, the people who keep the school's forms (administrators, and by default the registrar, HR and the Chief Accountant) also see **Document circulation** under **Tools**: where they upload and keep the forms each system offers for download. It is the same screen as **System → Document circulation** in their systems; see [Keep the school's forms](admin#keep-the-school-s-forms-document-circulation). **Forms & downloads** in the Tools sidebar is different: it lists the files Tools gives you to download, such as a scanning guide.

To try it with the demo school, sign in as `teacher.demo` (password `demo1234`), Maria Santos.

It takes:

- **PDFs**: their pages as they are, with what was filled in or stamped on them (form answers, stamps, comments shown on the page) drawn into the page. A PDF protected with a password asks for it (see [Add a protected PDF](#add-a-protected-pdf)); one that only stops printing or copying is added without asking.
- **Pictures**: JPEG, PNG and TIFF (scans of several pages too, each page a page). WebP, GIF, BMP, HEIC and other pictures your browser can show are converted in your browser first. Each picture becomes a page.
- **Documents**: Word (.docx, .doc, .rtf, templates and files with macros; the macros are never run), Excel (.xlsx, .xls), PowerPoint (.pptx, .ppt), OpenDocument (.odt, .ods, .odp), text (.txt), Markdown (.md), CSV and TSV, and HTML files. Each keeps its text and its design: its fonts, sizes and colours, highlights, spacing and indents, tables with their borders and shading, its page size, margins, headers and footers, and its pictures. Slides are drawn as they look. See [Turn a Word, Excel or PowerPoint file into a PDF](#turn-a-word-excel-or-powerpoint-file-into-a-pdf) for what is kept and what is not.
- **Code, data and logs**: .json, .xml, .sql, .log, .yaml, .py, .js and other text files, in a fixed-width font (JSON saved on one line is laid out to be read).
- **E-books and e-mails**: EPUB e-books without DRM (each chapter on a new page), and e-mails saved from your mail program (.eml, or .msg from Outlook): the subject, who sent it to whom and when, the message and its pictures; other attachments are named.
- **ZIPs**: every file inside that PDF Studio takes is added, in name order; the note under the upload names the ones that were not.

Each file can be up to 100 MB (2,000 pages). Large files are sent in pieces, with a progress bar; if your connection drops for a moment, the piece is sent again by itself. All your files together can be up to 600 MB, and one export can take pages from up to 400 MB of files.

Your files are yours only: nobody else sees them, not even administrators. They are deleted after 4 hours without use, when you choose **Start over**, and whenever ATLAS restarts. Each export is in the audit log (how many pages, from how many files, and the file name), never what is in it.

## Walkthrough

1. Sign in on the ATLAS home page and, under **Tools**, choose **PDF Studio**.
2. Drag a few files from your computer onto the page, or choose **choose files** (**Choose files** on a phone). Each one is converted as it arrives (*Converting report.docx…*), then its pages appear under **Pages** and the file under **Files**.
3. In **Pages**, every page of every file is a card, in rows that wrap to fit your screen: the first page of a picture or a scanned PDF shows the picture itself; a typed page shows its first words. Drag a card to another place, or use its arrows. **Turn left** and **Turn right** turn it; the bin removes it from the PDF (the file stays under **Files**, with **Add all pages** to put its pages back).
4. Tick several cards to change them together: turn them, move them **To the start** or **To the end**, or **Remove** them.
5. Choose the pencil on a page (or double-click it) to open the **page editor**: change its text, add text, white-out, highlights, ticks, today's date, a picture or your signature, or draw on it with a pen, a marker and shapes. **Sign**, above the pages, opens it ready to sign.
6. On the right, under **Export**, give the file a name, choose **One PDF**, and choose **Download PDF**. **Preview** opens it in a new tab first. To get something other than a PDF (a Word file to edit, an Excel sheet, pictures of the pages), choose it under **Format** first.

![PDF Studio with three files and their pages](pdf-studio.jpg)

![The page editor, with a line of text being changed](pdf-studio-editor.jpg)

## How to…

### Put several PDFs together

Add them all, put the pages in the order you want (drag a whole group: tick its pages, then drag one of them), and choose **Download PDF**. Pages keep their own size and content; only their order and turn change.

### Turn a Word, Excel or PowerPoint file into a PDF

Add the file. The PDF keeps every character of its text and its design:

- **Word, OpenDocument text, Rich Text and .doc**: the page size and margins, headers and footers with page numbers, the fonts, sizes, colours and highlights, bold, italic, underline and strike-through, spacing between lines and paragraphs, indents, lists, tables with their column widths, borders and cell shading, links and pictures.
- **Excel and OpenDocument sheets (.xlsx, .xls, .ods)**: one table per sheet (hidden sheets are left out; a sheet of more than 2,000 rows keeps the first 2,000), with the column widths, cell colours, borders and fonts, and numbers, amounts, dates, times and percentages as Excel shows them (*₱1,234.50*, *15/03/2026*, *12%*).
- **PowerPoint and OpenDocument presentations (.pptx, .odp)**: one page per slide, the slide's own size, drawn as it looks: its background (colour, gradient or picture), the master's and layout's design, shapes, text boxes where they are, bullets, pictures (cropped as on the slide) and tables in the theme's colours and fonts.
- **Web pages, e-mails and Markdown**: colours, sizes and fonts from the page's styles.

**Fonts.** A font saved in the file (Word and PowerPoint: *Options › Save › Embed fonts in the file*) is written into the PDF. A font that is not in the file is replaced by a similar one ATLAS has (Calibri by Carlito, Arial by Arimo, Times New Roman by Tinos, Courier New by Cousine, Cambria by Caladea), with the same letter widths, so lines break in the same places; a note under the file names the fonts replaced. Letters in Greek, Cyrillic and other European scripts are kept.

**Not kept**: charts (a note says how many were left out), shadows, 3D and glow effects, text wrapped around pictures, Chinese, Japanese, Korean, Arabic and Indian scripts (shown as **?**, and ATLAS says so), and older PowerPoint files (.ppt), which still give their text only. A damaged picture is left out and the note says so. For an exact copy of such a file, use **Save as PDF** in the program that made it and add that PDF here.

### Change the page size, margins or text size

Choose **Page setup** above the files. Choose the **Page size** (A4, Letter, Legal (long) or A5; for pictures also **Picture size**), the **Orientation** (*As the file suits* turns wide sheets, slides and pictures to landscape), the **Margins** in millimetres, the **Text size** of documents, and how **Pictures** fill their page. **Keep each document's own page size and margins** (ticked at first) lays a document out on the pages it sets; the size and margins you choose are then for files that set none (text, CSV, Markdown) and for pictures. Untick it to put every document on the page size and margins you choose. Tick **Also lay out again…** to apply it to the files already added, or apply it to one file with the gear on its row. PDFs keep their own pages. Pages laid out again keep their place in **Pages** and their turn; what you added in the page editor stays, but changes to the text of a page laid out again are dropped (its lines are new), and ATLAS says so.

### Remove, turn or reorder pages

Use the buttons on each card, or tick several and use the bar above the pages. Turning a page you changed in the page editor turns what you added with it, so it stays on the same words; signatures, pictures and text stay upright. **Reverse** puts the last page first (for a stack scanned back to front); **Blank page** adds an empty page at the end, to drag where you need it.

### Add page numbers, a header or a footer

Under **Export**, open **Page numbers, header and footer**. Tick **Number the pages** and choose the style (*1*, *Page 1 of 9*, *1 / 9*), where they go, the first number, and whether the first page (a cover) is left unnumbered. A **Header** and a **Footer** can use {page}, {pages}, {title}, {date} and {file}, for example *Confidential · {date}*. They are drawn on every page, upright even on a page you turned.

### Mark every page with a watermark

Open **Watermark** and type the text (*DRAFT*, *CONFIDENTIAL*, *COPY*). It goes across each page, in grey, red or blue, as strong as you set it.

### Get one PDF per file or per page

Under **Save as**, choose **One PDF for each file added (ZIP)** or **One PDF for each page (ZIP)**, then **Download ZIP**. Each PDF in the ZIP is named after its file (or numbered by page), with its own page numbers.

### Export as Word, Excel, text or pictures

Under **Export**, choose what to make under **Format**, then choose the download button. Its name says what you get: **Download Word**, **Download Excel**, **Download pictures**, or **Download ZIP** when the export is several files:

| Format | What you get |
|---|---|
| **PDF** | The pages exactly as they are, with page numbers, header, footer and watermark if you add them |
| **Word** (.docx), **OpenDocument text** (.odt), **Rich Text** (.rtf) | A document to go on working on: the text in paragraphs, text larger than the page's body text as headings, text in columns as tables, and the pictures, one page after another with a page break between them |
| **Web page** (.html) | The same, as one web page with its pictures inside |
| **Markdown** (.md) | The text with its headings, bold and tables marked; with pictures, **Download Markdown** gives a ZIP: the .md file with its pictures in a folder beside it |
| **Plain text** (.txt) | The words only |
| **Excel** (.xlsx), **CSV** | Every line a row; text that lines up in columns goes in columns, and numbers (*1,250.00*, *(300.00)*, *15%*) are numbers you can add up, each column of a table under its heading (numbers set flush right too). In Excel, each page has its own sheet, up to 60 pages; with more, every page goes on one sheet, one under another |
| **PNG pictures**, **JPEG pictures** | A picture of each page, at the **Sharpness** you choose (72 dpi for a screen, 150 for most uses, 300 to print); several pages come in a ZIP. JPEG files are smaller, PNG text is sharper |
| **SVG pictures** | Each page as a drawing that stays sharp at any size |

Everything you did in PDF Studio goes in: the order of the pages, turned pages, text you changed or added, white-out, ticks and signatures. **Save as** works for documents and spreadsheets too: **One document**, **One document for each file added (ZIP)** or **One document for each page (ZIP)** (*spreadsheet* for Excel and CSV). It is hidden for pictures: each page is its own picture, several in a ZIP.

Good to know:

- A PDF keeps how its pages look, not how its document was made, so ATLAS reads the text back from the pages: check the result, especially tables and columns. For the original Word or Excel file, ask whoever made the PDF.
- A scanned page is a picture: in Word, OpenDocument, Rich Text, a web page and Markdown it is the picture of the page; in text and spreadsheets it is left empty. ATLAS says so when you download, in a note under the download button that stays until your next download (a blank page is not counted). A scan whose text was recognised (you can select its words in a PDF reader) gives its text.
- Headings are found page by page, from text larger than the page's own body text, so files with different text sizes put together keep their headings.
- Page numbers, header, footer and watermark go on PDFs and pictures, not into documents to edit. Only a PDF gets a signature record page.
- Up to 300 pages at a time for documents, spreadsheets and SVG, and 100 for PNG and JPEG (your browser draws them, so a large export at 300 dpi takes a moment).

![Export with Format set to Word](pdf-studio-export-formats.jpg)

### Change the text on a page

1. Open the page in the editor (the pencil on its card) and choose **Change text on the page**. Each line of the page's text is outlined in blue.
2. Choose the line to change, and type the new words in the panel on the right. Under **Font**, ATLAS names the line's own font (for example *DM Sans Bold*) and keeps it. Change the **Size**, the **Font**, **Bold**, **Italic** or the **Colour** if you need to.
3. Choose **Done**. In the PDF, the old words are taken out of the page itself (they cannot be found or copied any more) and the new ones are written where the old ones began.

![Changing a line: its own font kept, the document's styles and colours on the right](pdf-studio-fonts.jpg)

**The document's own fonts.** A PDF carries its fonts with it, and ATLAS writes the new words in that same font, so they match the rest of the page. The panel says so: *Written in DM Sans Bold, the font in this document.* Most PDFs keep only the letters they use, though. If you type a character the file's copy of the font does not have (often a digit or a capital that appears nowhere else in the document), the panel lists it, and the whole line is written in the closest standard font (Helvetica, Times or Courier) instead. Change that character, or accept the standard font. The **Font** list has the document's fonts under *In this document* and the standard ones under *Standard*. With a document font, **Bold** and **Italic** come from the font itself.

**The document's styles and colours.** Under **Styles in this document**, the panel lists the text styles the page uses most (font, size and colour, each shown as it looks). Choose one to give the words that style, for example to make added text look like the page's headings. Under **Colour**, the first row, *This document*, has the page's own colours.

The standard fonts have the letters of Western European languages: a character they do not have (for example Chinese, Greek or some symbols) is written as **?**, and ATLAS warns you when you export. A few fonts cannot be written in again (fonts drawn as pictures, and fonts for vertical writing); ATLAS says so and uses the closest standard font. A line drawn inside a picture or a drawing on the page cannot be changed (it is outlined in dots): cover it with **White-out** and use **Add text**. A scanned page is a picture: it has no lines of text to change.

### Add text, white-out, highlights, ticks and dates

In the page editor:

- **Add text**: choose where it begins, then type it on the right; drag its corner to make it wrap. To match the page, choose one of its **Styles in this document** or one of its fonts under **Font**.
- **White-out**: drag over what to hide. A white box covers it, but whatever is under it stays in the file: to take text out, use **Change text on the page**.
- **Highlight**: drag over the words.
- **Tick** and **Cross**: choose where they go; **Today's date**: choose where it goes (you can edit it afterwards).
- **Picture**: pick a picture (a logo, a stamp), then choose where it goes.

On a phone or tablet, swipe to move around the page and tap where things go; with **White-out** and **Highlight** a swipe draws, so choose **Select and move** to scroll again.

### Draw and paint on a page

The page editor has paint tools, for marking up a page by hand:

- **Pen**: draw freely with the mouse, a finger or a pen, for a circle around a figure, an underline or a note in the margin.
- **Marker**: draw over words to mark them, as with a highlighter pen; the words stay readable.
- **Shapes**: a **Rectangle**, an **Ellipse**, a **Line** or an **Arrow**. Drag on the page to draw it, and hold **Shift** for a square, a circle or a line straight across, down or at 45°. A rectangle or an ellipse can be filled (**Fill it**) and a rectangle can have **Rounded corners**.
- **Eraser**: drag over pen, marker and shape drawings to rub them out (text, white-out and pictures are removed with **Select and move** and **Delete**).

With a paint tool chosen, the panel on the right sets its **Colour**, **Thickness** and **Opacity** for what you draw next. ATLAS remembers them in your browser for next time. To change something already drawn, choose **Select and move** and choose its line: the panel then changes that drawing (its colour, thickness, fill, or another shape), and you can drag it, resize it from its corner, or press **Delete**.

![Drawing on a letter: a marker over the heading, a pen circle and an arrow in the heading's red, picked with the eyedropper](pdf-studio-paint.jpg)

### Pick a colour from the page (eyedropper)

To use a colour that is already on the page (a logo's blue, a heading's red):

1. Choose **Eyedropper** (or the eyedropper button beside any **Colour** in the panel).
2. Choose on the page where the colour is.

The colour goes to what you had selected (text, a white-out box, a drawing, a mark). With nothing selected, the pen and the shapes draw with it next. Each colour you pick is kept under **Recent** in every colour field, so you can use it again with one click. **Alt**-click with the pen, the marker or the shapes also picks a colour. Press **Esc** to stop picking.

In Chrome and Edge on a computer, **Pick from anywhere on the screen** (in the panel, with the eyedropper chosen) takes a colour from anything on your screen, such as your school's website.

### Change a picture or a signature

Choose a picture you added (or your signature) with **Select and move**. The panel on the right has picture tools:

- **Turn and flip**: **Left** and **Right** turn it a quarter; the two **Flip** buttons mirror it across or upside down.
- **Crop**: cut a share off the **Top**, **Bottom**, **Left** or **Right**.
- **Make a colour see-through**: for a logo or a stamp on a white or coloured background. **Remove the white** makes the white see-through; **Pick the colour** takes another one from the page with the eyedropper. **How close** sets how near a colour must be to go too.
- **Border and corners**: a **Border** in the colour you choose, and **Rounded corners**.
- **Blur and colour**: **Blur** the picture (for a face or a number that should not be read), or make it **Black and white**.

**Back to the original** undoes all of these. ATLAS keeps the original picture while PDF Studio is open in that browser tab. After a reload, what the picture looks like then becomes its starting point.

**Select and move** picks anything you added: drag it to move it, drag its corner to resize it, press **Delete** to remove it, use the arrow keys to nudge it. On a phone or tablet, tap it, then drag it, or choose **Remove** in the panel. **Undo** (or Ctrl+Z) goes back a step. The arrows at the top go to the previous or next page. A card with changes shows how many; a signed page shows **Signed**.

### Sign a PDF

1. Choose **Sign** above the pages (or **Signature** in the page editor).
2. **Draw** your signature with the mouse, a finger or a pen; or **Type** your name and pick a style; or **Upload** a picture of your signature (ATLAS makes the paper around it see-through). Tick **Remember it in this browser** to find it under **Saved** next time.
3. Choose **Use this signature**, then choose the place on the page where it goes. Drag its corner to size it. Sign other pages the same way.
4. Export as **One PDF**. With **Add a signature record page** ticked (it is, unless you untick it), ATLAS adds a last page saying who signed, when, on which pages, and a record code such as *ATLAS-7KQ2-M9XA*, and keeps a fingerprint of the file.

This is a signature drawn on the page, with ATLAS's record of who signed and of the file as it was. It is not a digital certificate signature that PDF readers check by themselves.

### Verify a signed PDF

Choose **Verify a signed PDF** at the top and choose the file. ATLAS compares it with the record it kept when it was signed:

- **Unchanged since it was signed**: the same file, with who signed it and when.
- **This file was changed after it was signed**: it names a record, but its contents are not the ones that were signed (even one changed character shows). Ask the signer for the original.
- Otherwise, it was not signed in this ATLAS's PDF Studio, or its record page was taken out.

### Add a protected PDF

Add it like any other file. If it needs a password to open, PDF Studio asks for it: type it and choose **Open** (or **Skip this file**). ATLAS uses the password once, to read the file, and does not keep it. PDF Studio works with an unprotected copy of its pages, and the PDF you export is not protected: keep it as safe as the original.

A PDF that only stops printing or copying (many statements and forms) is added without asking. A PDF protected with a certificate cannot be opened here: save an unprotected copy in the program that opens it.

### Add many files at once

Select them all, or put them in a ZIP and add that: every file in it that PDF Studio takes is added, in name order (folders included). While large files upload, a bar shows how far each one is.

### Start over

Choose **Start over** at the top: every file and page goes from PDF Studio (download what you need first).

## Screens at a glance

| Screen | What it is for |
|---|---|
| PDF Studio | Add files (drop or choose); **Files**: each file with its kind, size and pages, its **Page setup** and remove; **Pages**: every page as a card to drag, turn, edit or remove, with **Select all**, **Sign**, **Blank page** and **Reverse**; **Export**: the file name, the **Format** (PDF, Word, OpenDocument, Rich Text, web page, Markdown, text, Excel, CSV, PNG, JPEG or SVG), one file or a ZIP, page numbers, header and footer, watermark, document details, the signature record page, **Download** and **Preview**; **Verify a signed PDF** |
| Page editor | One page at a time: **Change text on the page**, **Add text**, **White-out**, **Highlight**, **Tick**, **Cross**, **Today's date**, **Signature**, **Picture**; the panel on the right for what is selected, with the document's fonts, **Styles in this document** and colours; **Undo**, the previous and next page, **Done** |
| ATLAS home | **Tools**: the PDF Studio card (a small tile in **Compact**) that opens it (also in the **Systems** menu of every system) |
| Admin panel → Home page & systems | **Tools**: the account types that may use PDF Studio (administrators) |
| Document circulation | For the people who keep forms: every form of the modules they keep, with versions (the same screen as **System → Document circulation**) |
| Forms & downloads | The files Tools gives you to download (for example a scanning guide), latest version only |

## Questions

**Why does my Word document look a little different in the PDF?**
ATLAS lays the document out itself, with its fonts, colours, spacing, tables and pictures. A font that is not saved in the file is replaced by a similar one (the note under the file names it), so letters can look slightly different, and charts, shadows and text wrapped around pictures are not kept. To keep the fonts exactly, save the file with its fonts embedded (Word: *File › Options › Save › Embed fonts in the file*) and add it again; for an exact copy, use **Save as PDF** in Word and add that PDF here.

**Why was a picture in my document left out?**
Only JPEG and PNG pictures can go into the PDF here. Pictures saved as EMF or WMF (common for charts and logos in Office), and pictures that are damaged in the file, are left out, and the file's note says how many.

**Why is a character shown as "?" in my PDF?**
No font ATLAS has can write it. ATLAS's fonts cover the Latin, Greek and Cyrillic alphabets and common symbols, in documents you add and in the text you add or change (page numbers, header, footer, watermark, text in the page editor). Chinese, Japanese, Korean, Arabic, Hebrew and Indian scripts are not covered: such characters become **?**, and ATLAS tells you which. In Word, Excel and the other documents, ATLAS puts back the characters you typed where it can. Embed the document's fonts in the file, or make the PDF in the program that made the document and add that PDF here.

**Why is part of a page a grey box?**
That part is a picture in a format browsers cannot show (JPEG 2000 or JBIG2, used by some scanners); the page editor says so. It is only how PDF Studio shows it: the picture stays as it is in the PDF you download (use **Preview** to see it).

**A logo shows on a black square.**
Before 12 December 2026, the pages PDF Studio showed lost the see-through background of some pictures: a logo saved from LibreOffice, Word or a design tool could show on black, though the PDF itself was fine. Open the file again: logos and other see-through pictures now show as they print. If you turn such a PDF into Word, a logo saved as a JPEG with a see-through mask can still come out on black there: put the original logo back in Word.

**Why does a page look slightly different in PDF Studio than in my PDF reader?**
ATLAS draws each page itself. It shows the PDF's own fonts when they are TrueType fonts (the most common kind, made by Word, Google Docs, browsers and most design tools). Other fonts show in your browser's closest font, so their letters can differ a little (the words and their places are the same). Use **Preview** to see the PDF exactly as it will be.

**Why are my changed words in Helvetica and not in the document's font?**
The file's copy of the font does not have one of the characters you typed (the panel lists them); the line is then written in the standard font, and a letter that font lacks (Greek or Cyrillic, for example) in a similar font ATLAS has. PDFs usually keep only the letters they use, so a digit or a capital that appears nowhere else in the document is often missing. Change those characters, or use a style or font from the document that has them.

**Is a signature made here legally binding?**
It is a signature you place on the document, with ATLAS's record of who signed, when, and of the file as it was signed. Whether that is enough for a given document is for the school's offices and its legal counsel to say; documents that need a digital certificate signature need one from a certificate provider.

**Why are the paragraphs or tables in my Word file not quite right?**
A PDF only says where each word goes on the page. ATLAS joins lines into paragraphs, finds headings by their size and tables by text that lines up in columns, which works for most reports, letters and forms. Pages with text in several columns, text boxes or text drawn as shapes can come out in a different order. If you have the original document, use it.

**Can someone else see my files?**
No. Each person sees only their own files, and they are deleted after 4 hours without use. Administrators see in the audit log that you exported a PDF (how many pages, the file name), never its contents.

**Why is PDF Studio not on my ATLAS home?**
It is not switched on for your account type (ATLAS says *PDF Studio is not switched on for your account type* if you open its address). Ask an administrator: they choose who may use it under **Admin panel → Home page & systems → Tools**. Students and parents do not have it unless the school switches it on for them.

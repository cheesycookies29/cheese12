---
id: whats-new
title: What's new in CORE
summary: The changes in each update, newest first, and which guide explains them.
roles: admin, hr, hrstaff, payroll, it, support, sales, salesmgr, pm, employee, eventstaff
apps: home
order: 2
---

## December 2026

### CORE opens faster: your browser keeps its screens (0.94.0)

- **After your first visit, CORE opens without fetching its screens again**: your browser keeps them, with the styles and fonts, until CORE is next updated. Only your data is fetched. See [Getting started](getting-started#questions).
- **Each module's screens are fetched when you first open it**, not all at once at sign-in: the sign-in page and the CORE home load about a quarter of the files they did.
- **The Dev log's count of new releases** on the CORE home, the menu and the Admin panel reads only the version numbers, not the whole log (about 300 KB less on every visit for administrators).
- **No need to clear your browser's cache after an update.** If CORE was updated while you had it open, it reloads once when you next open a screen. See [Getting started](getting-started#questions) and, for administrators, [Run CORE on a Windows PC or a cloud server](admin#run-core-on-a-windows-pc-or-a-cloud-server).

### CORE home: the Today line comes first (0.93.0)

- **The line at the top of the CORE home appears at once**, with your attendance and **Clock in**, without waiting for the figures on your modules. A figure that takes too long is left out. See [Getting started](getting-started#walkthrough).
- **New links in that line**: **Sales tasks** (your sales tasks due, the overdue ones in red) and, for Service Desk agents, **Tickets for you** (assigned to you, waiting on your reply). See [Sales & CRM](sales) and [IT Service Desk](service-desk#the-overview).
- **What fails says so**: a count that cannot be read keeps its link with **Try again**; the company's forms say *Couldn't load* with **Try again**; a page that did not load offers **Try again** and **CORE home**; a clock-in that failed says *You are not clocked in*.
- **Compact tiles show what needs you first** (pending requests, low stock, tickets overdue), the CORE home follows your browser's text size, and the keyboard focus is never hidden under the top bar.

### PDF Studio: paint tools, an eyedropper and picture tools (0.92.0)

- **Draw on a page** in the page editor: **Pen**, **Marker**, **Shapes** (rectangle, ellipse, line, arrow) and an **Eraser**. Each has its own colour, thickness and opacity, and what you draw is drawn into the PDF crisply at any size. See [Draw and paint on a page](pdf-studio#draw-and-paint-on-a-page).
- **Eyedropper**: take a colour from the page (a logo's, a heading's) for text, white-out, drawings or marks; picked colours stay under **Recent** in every colour field. See [Pick a colour from the page](pdf-studio#pick-a-colour-from-the-page-eyedropper).
- **Picture tools** for a picture or signature you add: turn, flip, crop, make a colour see-through (remove a white background), border, rounded corners, blur, and black and white. See [Change a picture or a signature](pdf-studio#change-a-picture-or-a-signature).

### PDF Studio: logos keep their see-through background (0.91.0)

- **A logo in a PDF's header no longer shows on a black square** in PDF Studio's pages and the page editor. Pictures with a see-through background, as LibreOffice, Word and design tools save them, show as they print. See [PDF Studio](pdf-studio#questions).

### The CORE home: the rest of the design review (0.90.0)

- **The page stays still while it loads.** The Today line, the cards' figures and the forms keep their room while they arrive, so a tap lands where you aimed.
- **If your attendance can't be read**, the Today line says so, with **Try again** and a link to **My Home**, instead of losing the **Clock in** button. See [Getting started](getting-started#walkthrough).
- **Back brings you back where you were** on the CORE home, with the tile or link you chose selected. **Skip to content** is the first **Tab** on every page, and each page has its own name in your browser's tab.
- **Dates read month first**, as everywhere else in CORE (*Friday, December 11*; *You didn't clock out on Thu, Dec 10*). The link to your project tasks is **Project tasks**, with the number *overdue* in red. See [Projects](projects).
- **Coming to CORE** stays open or folded as you leave it, and says what each item is.
- **IT Assets** says *The equipment assigned to you* when that is what you see; **HR Management** says *The employee directory* when you only read employee records. **All** under **Forms & downloads** opens the company-wide forms on a page of the CORE home, with **CORE home** to go back.
- Cards and tiles are easier to read with a screen reader, and dark mode shows **Clock in** and locked tiles clearly.

### Every file you add to PDF Studio keeps its text and design (0.89.0)

- **Documents look as they do in Word.** Word, OpenDocument, Rich Text and .doc files keep their page size and margins, headers and footers, fonts, sizes, colours, highlights, spacing, indents, and tables with their widths, borders and shading. Excel and OpenDocument sheets keep their column widths, cell colours, borders and fonts; web pages and e-mails their colours and sizes. See [Turn a Word, Excel or PowerPoint file into a PDF](pdf-studio#turn-a-word-excel-or-powerpoint-file-into-a-pdf).
- **Slides are drawn as they look.** PowerPoint (.pptx) and OpenDocument (.odp) presentations become one page per slide at the slide's own size, with the background, the master's design, shapes, text boxes, bullets, pictures and tables where the slide has them.
- **Fonts and every character kept.** A font saved in the file is written into the PDF; one that is not is replaced by a similar font with the same letter widths, and the note under the file names it. Greek, Cyrillic and other European letters no longer become **?**, in documents and in the text you add or change in the page editor, the header, footer and watermark.
- **Page setup**: **Keep each document's own page size and margins** (ticked at first); untick it to put every document on the size you choose. See [Change the page size, margins or text size](pdf-studio#change-the-page-size-margins-or-text-size).
- A damaged picture in a file is left out with a note, instead of stopping the conversion.

### PDF Studio keeps a document's own fonts and design (0.88.0)

- **Changed text keeps the document's font.** In the page editor, **Change text on the page** names the line's font (for example *DM Sans Bold*) and writes the new words in it, using the font the PDF carries, so they match the rest of the page. When the file's copy of the font lacks a character you type, the panel lists it and that line uses the closest standard font. See [Change the text on a page](pdf-studio#change-the-text-on-a-page).
- **The document's styles and colours.** The panel lists the page's text styles (font, size and colour, shown as they look) and its colours. One click gives added or changed words the same look. The **Font** list has the document's fonts too.
- **Pages look like the PDF.** PDF Studio now draws pages with the PDF's own TrueType fonts, not your browser's nearest font.

### The CORE home: the design review's fixes (0.87.0)

- **Forgot to clock out yesterday?** Clocking out the next morning no longer puts today's time on yesterday's record (a made-up day of hours that could reach payroll). The day stays open for HR to correct, the CORE home and My Home tell you so, and you clock in for today as usual. A night shift past midnight is not affected. See [Clock in and out](employee#clock-in-and-out).
- **Clock out asks first**, because you can clock in only once a day. Messages such as *You are already clocked in, since 8:42 AM.* now speak to you, with the time as on a clock.
- **What is coming** (modules in development and the integrations) is one **Coming to CORE** row at the end of the CORE home, folded after your first visit, instead of large cards among your modules. See [Getting started](getting-started#walkthrough).
- The CORE home **appears at once** and its figures fill in; **Administration** comes right after your modules; **Compact** also shrinks the company's forms to small tiles; figures that are zero are left out; employees' **HR Management** shows leave left and the latest payslip.
- **Event staff** see their YEP tool first, with its live check-in figures. An account that can open nothing is told why.
- **Tasks due** opens **My work** at the late tasks. The keyboard focus stays on the clock button and the carousel arrows. In dark mode the current dot, the pressed **Cards** / **Compact** button and the footer's CORE mark are easier to see.
- Under your name, CORE shows the role set for you, else your **job title**, else your account type (it said *Employee* for administrators). The greeting skips titles such as *Ma.* or *Engr.*

### The reception QR poster in the Legati look (0.86.2)

In the **Corp Comm YEP tool**, the reception QR code on **Generate QR** now looks like the guest page it opens: a Legati Green band with the Legati mark and gold chevrons, the event's name in Legati's serif, the QR code on a gold-edged card, and *Legati webapp | powered by CORE* at the foot. The A4 poster and A5 card (PDF or PNG) are drawn that way, **Print** now prints that same poster instead of the plain code, and a long event name is made smaller rather than cut. See [Corp Comm YEP tool: Events](custom-app-events.md).

### Tables of up to 12 chairs (0.86.1)

In the **Corp Comm YEP tool**, a table now seats up to 12 (it was 10), in new events and in events already made. The Super Administrator sets it on **Setup**: **Edit** a table and set **Chairs (1 to 12)**, or, while nobody has a seat, **Lay out the room again** with up to 12 **Chairs per table**. A table's chairs are spaced evenly around it on the room plan, on the chair dial and on the printed seating plan, so a table of 12 in a room of 10 never draws one chair on top of another. See [Corp Comm YEP tool: Events](custom-app-events.md).

### Export the guest list to Excel or CSV (0.86.0)
- **Events → Find guest** has **Export to Excel** and **Export to CSV** for the Super Administrator: the whole guest list with each guest's details, arrival and seat. The Excel file has a frozen header row with filters. **Event control → Exports** adds **Guests (Excel)** and **Seating (Excel)** beside the CSV files. See [Events](custom-app-events).

### Top bar menus open when you point at them (0.85.9)
- With a mouse, **Modules**, **Chat**, **Notifications** and the menu under your name open when you rest the pointer on them and close a moment after you move away. Clicking still works, and a menu you click or use stays open. Tapping on a phone or tablet, and the keyboard, work as before. Drop-down menus now fade in and out. See [Getting started](getting-started).

### The ticket queue and ticket page match the new overview (0.85.8)
- **IT Service Desk → Tickets**: status, priority and what is due are plain words instead of coloured pills: priority has a small square (red for urgent, amber for high), and **Due** says *Reply 2 days late* in red or *Reply in 1 h*. A ticket waiting on the desk has a dot and a bold subject. See [The queue](service-desk#the-queue).
- **A ticket**: the line under the title says the status, priority, what is due and who asked. The conversation reads like an email thread, with each person's picture or initials; an internal note sits on a warm tint and says *Internal note, agents only*. See [A ticket with a reply and an internal note](service-desk#a-ticket-with-a-reply-and-an-internal-note).

### A cleaner IT Service Desk overview (0.85.7)
- **IT Service Desk → Overview** is redesigned. The five coloured tiles are one bar of counts, each with a line saying what it means now (*Oldest 7 days late*, *Longest 5 h*); only an overdue count is red. The email notice is a single line under the title. **Needs attention** is the wider column on the left, with plain rows: priority, ticket, who asked, and what the desk owes next (*Reply 7 days late*). See [The overview](service-desk#the-overview).

### Find guest: select guests and remove them at once (0.85.6)
- Corp Comm YEP tool: the Super Administrator has **Select** above the list on **Find guest**. Tick guests, or **Select all** (every guest the search and filters find), then **Remove selected** takes them all off the list in one step, freeing their seats. See [Add, edit or remove a guest](custom-app-events#add-edit-or-remove-a-guest-super-administrator).
- A guest removed from the list is now also taken out of the staff bell (*… is waiting for a table*).

### The first name in the guest page greeting; fixes to sounds and Cancel my check-in (0.85.5)
- Corp Comm YEP tool: the guest page and the invitation page greet a guest who has a title with their first name too: *Welcome, Ms. Ana Dela Cruz.* (it said *Ms. Dela Cruz*). Guests without a title are greeted by their first name, as before. See [The guest page](custom-app-events#the-guest-page).
- Corp Comm YEP tool: a guest who cancels their check-in now stays on *Your check-in is cancelled.* (a status check on its way could replace it), and is taken out of the staff bell. A guest who checks in again chimes again on My queue. **Sound on** plays its test chime on the first tap. See [The guest page](custom-app-events#the-guest-page).

### Sounds for arrivals and table changes; guests can cancel their check-in (0.85.4)
- Corp Comm YEP tool: **My queue** and the **room plan** chime when a guest arrives in your waiting list, and play another chime when a seated guest moves to another table. **Sound on** in the bar turns it off on that device. Tap the page once after opening it: browsers play sound only after a tap. See [Work from My queue](custom-app-events#work-from-my-queue).
- **The guest page** chimes, and vibrates where the phone can, when the guest checks in, when their table is ready and when staff move them (*Your table has changed.*).
- **Cancel my check-in**: while a guest waits at **PENDING SEATING**, they can cancel their own check-in on their phone or invitation page. A listed guest shows as not arrived again; a walk-in is taken off the list. Once seated it cannot be cancelled. See [The guest page](custom-app-events#the-guest-page).

### Nobody is seated automatically; administrators seat guests (0.85.3)
- Corp Comm YEP tool: **CORE never seats a guest by itself.** A guest who says **Yes** on their invitation now gets *We will email your table* and waits in **Exceptions** (*… said Yes and has no seat yet*) until the Super Administrator or an administrator taps **Reserve a seat…**; CORE then emails them their table. The **Seat on Yes** setting is gone; seats it reserved before are kept. The sample guest page on **Generate QR** now stays at *Pending seating*, as a guest's page does until staff seat them. See [The guest's answer, and reserving their seat](custom-app-events#the-guest-s-answer-and-reserving-their-seat).
- **Administrators seat guests**: an administrator (an account that can manage Corp Comm YEP tool) can now check in, seat, move, swap and send back any guest at any table, and reserve a seat, in every event without being on its staff. My queue shows them every guest waiting, and the room plan's drag and drop works for them. Releasing reservations, the event's settings, the guest list, approvals and Event control stay with the Super Administrator. See [Before you start](custom-app-events#before-you-start).

### The guest page in the Legati look (0.85.2)
- Corp Comm YEP tool: the page guests check in on (and the invitation page) now looks like the Legati site: Legati Green, White and Gold, the Legati mark and its chevrons on the band, Legati's serif for the event's name, headings and the table number, and buttons in Legati's spaced capitals. The footer says *Legati webapp | powered by CORE*. Nothing a guest does changes. See [The guest page](custom-app-events#the-guest-page).

### Room plan: drag a name onto a table (0.85.1)
- Corp Comm YEP tool: on **Room plan**, drag a guest's name from **Waiting for a seat** onto a table and they are seated at its **next open chair** (the lowest-numbered one free; reserved chairs are skipped). The message says which: *Dara Tres: table 10, chair 3.* A table that is full, not yours, or not for that kind of guest is left as it is, with the reason beside the plan. Choosing a name, then a chair, still works, and is the way on a phone. See [Use the room plan](custom-app-events#use-the-room-plan).

### Generate QR: the reception QR and a sample guest page on their own tab (0.85.0)
- Corp Comm YEP tool: a new **Generate QR** tab in the sidebar. It says whether the guest page is **open right now** and, if not, why guests see *Please see the registration desk.* (event not live, window not open or closed, Self check-in off, Read only on) and where to change it. The event's Super Administrator taps **Generate QR** for the reception QR code, to print or download as a poster. Beside it, a **sample guest page** in a phone frame shows exactly what guests see in each way of checking in, with made-up names and *Table 5*; nothing in it checks anyone in. On Event control, **Reception QR sheet** is now **Generate QR** and opens this tab. See [Generate QR](custom-app-events#generate-qr-the-reception-qr-and-a-sample-guest-page).
- Event control: **Reconcile paper seating** no longer stays greyed after you enter the lines once.

### Guest page: no longer stuck on "Please see the registration desk" (0.84.9)
- Corp Comm YEP tool: when staff undid a phone's check-in (or removed the guest), that phone kept showing *Please see the registration desk.* even after a reload. It now says so once; reloading the page or scanning the reception QR again shows check-in (the name search) again. See [A wrong name picked](custom-app-events#pick-your-name-from-the-list-venue-qr-only).

### The guest page: find your name by typing; the chair number is for staff (0.84.8)
- Corp Comm YEP tool: on the guest page (pick your name), guests now **type their name** and the list narrows as they type, from the first letter: any part of the surname or first name, with case, accents, spaces and hyphens ignored (*delacruz* finds *DELA CRUZ, Juan*). The long drop-down is gone. See [Pick your name from the list](custom-app-events#pick-your-name-from-the-list-venue-qr-only).
- Guests no longer see their **chair number**: the guest page, the invitation page and the emails give the **table** only (*Table 5*), and the small gold line says *Your table*. Staff screens still show table and chair, and the usher seats the guest. Moving a guest to another chair at the same table no longer emails them. See [Seat emails](custom-app-events#seat-emails).

### The guest page in CORE's look (0.84.7)
- Corp Comm YEP tool: the guest page (check-in, your seat, invitations) now shows the event's name on a maroon band with a faint gold CORE mark, a small gold line saying what the page is for (*Guest check-in*, *Your seat*, *Your invitation*), the card lifted over the band, and the CORE mark with *CORE | Powered by Lancaster* at the bottom (in place of the *Data powered by Lancaster CORE technology* line). Nothing a guest does changes. See [The guest page](custom-app-events#the-guest-page).

### Find guest: the whole list scrolls (0.84.6)
- Corp Comm YEP tool: the **Find guest** list scrolls inside its box and loads more guests as you reach the end, so every guest can be reached (before, it stopped at 60 and asked you to type more of the name). The line under the list says how many are shown. See [Find a guest at the desk](custom-app-events#find-a-guest-at-the-desk).

### Add, edit or remove a guest on Find guest (0.84.5)
- Corp Comm YEP tool: the Super Administrator can **Add guest** on Find guest (one guest by hand, with the same checks as an upload), and on a guest's sheet **Edit details…** and **Remove from the list…** (their seat is freed; adding them again puts them back). See [Add, edit or remove a guest](custom-app-events#add-edit-or-remove-a-guest-super-administrator).
- **Delete event…** now has a red button in its dialog.

### Delete an event (0.84.4)
- Corp Comm YEP tool: **Setup → Delete this event** removes an event with its tables, guest list, seats, history and queued emails. Administrators only; the event must not be *Live* (close it first), and you type its name to confirm. It cannot be undone. See [Delete an event](custom-app-events#delete-an-event-administrators).

### Pick your name: clearer when there are no names (0.84.3)
- Corp Comm YEP tool: when the guest page has no names to offer (everyone is here, or no guest list was uploaded to the event), it now says *There are no names to choose from. Tap I'm a walk-in, or go to the registration desk.* instead of saying everyone had checked in. **Next** is plainly greyed until a name is chosen.

### Pick your name: a drop-down of every name; Upload guest list on Find guest (0.84.2)
- Corp Comm YEP tool: in *Pick your name from the list (venue QR only)*, the guest page now shows a **drop-down of every guest on the list not yet here** (*DELA CRUZ, Juan*, by surname, grouped by letter) instead of asking for 3 letters of the surname. The guest chooses their name, taps **Next**, then **Yes, this is me**. Anyone with the reception QR can see every name: keep the QR inside the venue. The poster now says *Scan, choose your name from the list, or tap I'm a walk-in.* See [Pick your name from the list](custom-app-events#pick-your-name-from-the-list-venue-qr-only).
- Once seated, the guest page adds *Keep this page open in your browser: if your table changes, it updates here.*, and every guest page ends with *Data powered by Lancaster CORE technology* in small type.
- **Find guest → Upload guest list** (Super Administrator): the same CSV or Excel upload as **Setup → Guest list**, in a dialog, for late names at the desk. See [Find a guest at the desk](custom-app-events#find-a-guest-at-the-desk).

### Reception QR sheet with the presence key on (0.84.1)
- Corp Comm YEP tool: with the presence key on, **Event control → Switches → Reception QR sheet** used to print a QR code of the plain guest page address, which cannot check anyone in (the guest saw *Scan the QR code at the reception*). It now asks *Make a new key and its QR sheet?*: **Make a new key and QR** makes a new key and opens the QR sheet and poster that carry it. QR codes printed before stop working; guests already checked in keep their page. See [Event control](custom-app-events#event-control-super-administrator).

### Pick your name from the list at the door (0.84)
- Corp Comm YEP tool: a third way for guests to check in, **Guest check-in** → *Pick your name from the list (venue QR only)*. On a phone that scanned the reception QR, the guest types the first 3 letters of their surname, taps *DELA CRUZ, Juan* from up to 8 guests on the list not yet here (two of a name show their company), and taps **Yes, this is me**. The page shows **PENDING SEATING**, then *Your table:* **TABLE 5** and the seat as soon as staff seat them. See [Pick your name from the list](custom-app-events#pick-your-name-from-the-list-venue-qr-only).
- It needs the event's **presence key**: the choice is greyed until the key is on, and the key cannot be turned off while it is chosen. A phone that did not scan the reception QR is asked to scan it, or gets the desk code. The poster says *Scan, type the first 3 letters of your surname and pick your name, or tap Walk-in.*
- **I'm a walk-in**: someone not on the list types their surname, first name and company and is checked in at once, waiting for a table, marked **Added at the door**. A name that is on the list is told to pick it instead.
- **Every staff member and the Super Administrator get a bell notification** for each guest who checks in on the guest page and waits for a table (*Juan DELA CRUZ (Northbay Bank) checked in on the guest page and is waiting for a table*, *Walk-in Maria SANTOS (Acme Corp) is waiting for a table*), linking to the guest; after 10 in a minute, one summary for the rest.
- **Undo check-in**: any staff member can now undo a check-in made on a guest's phone while the guest has no seat (a wrong name picked); the phone that checked in then says to see the desk. See [Help a guest who shows a code](custom-app-events#help-a-guest-who-shows-a-code).
- The guest page shows **PENDING SEATING** and **SEATED** tags in every way of checking in, and the table in capitals.
- **Limits** per phone, per network address and per event keep anyone from copying the guest list or checking in other people (a busy door on one Wi-Fi stays inside them). If it looks like copying, the name list pauses for 5 minutes (guests are checked in at the desk) and the Super Administrator gets it in their bell and **Exceptions**, with **Resume the name list**. **Exceptions** also says when more than 15 guests pick their name in a minute or more than 5 walk-ins add themselves in 10 minutes. See [Pick your name from the list](custom-app-events#pick-your-name-from-the-list-venue-qr-only).
- **Undo guest page check-ins since (Manila time)** under **Event control → Switches**: undo every check-in made on the guest page since a time (guests staff seated are kept), after a count and a confirm.

### Check-in by name uses the guest list (0.83.1)
- Corp Comm YEP tool: with **Guest check-in** set to *First and last name (guest list)* (it was *First and last name, anyone*), the guest page says *Type your first and last name as they appear on your invitation (the guest list).* Only a name on the uploaded guest list checks in (*You're checked in…*, then **Table N** once staff seat them). A name that is not on the list is no longer added: the guest gets the desk code (*Please see the registration desk and show this code: R-1234*) and nothing is saved. See [The guest page](custom-app-events#the-guest-page).
- At the desk, typing that code in **Find guest** shows *Name not on the guest list: check the spelling with the guest, look them up by name, or record them as a walk-in for approval.* **Add walk-in** is how someone not on the list gets in, approved by the Super Administrator. See [Help a guest who shows a code](custom-app-events#help-a-guest-who-shows-a-code).
- Guests already **added at the door** keep their badge, filter, count and place in the exports; the count and the filter show only while there are any. The inbox item about many guests adding themselves is gone.

### Sign in with Keycloak (0.83)
- **Single sign-on with Keycloak**: your company can let people sign in to CORE with their company account in Keycloak, with a button whose words the company chooses (for example *Sign in with LTDC ID*) above the username and password. It is optional: everyone's username and password keep working. It is off until an administrator sets it up; nothing changes for anyone before then. See [Sign in with your company account](getting-started#sign-in-with-your-company-account-single-sign-on).
- Administrators set it up under **Admin panel → Sign-in & security → Keycloak sign-in**: the realm's **Issuer URL**, CORE's **Client ID** and **Client secret** (kept encrypted, never shown again), optional **Allowed email domains**, the **Button text**, the redirect URI to copy into Keycloak, **Test the connection**, and *Off* or *On, alongside username and password*. See [Set up Keycloak sign-in](admin#set-up-keycloak-sign-in).
- CORE creates no accounts: a Keycloak user signs in the CORE account whose **Sign-in email** (set by an administrator in **Users & Access**) is their email in Keycloak, only when Keycloak has verified it, and is then remembered on the account by their Keycloak user ID. **Fill sign-in emails from HR work emails** shows which accounts could take the work email on their employee record, and why others are left out; only the accounts you tick are filled in. **Users & Access** shows who is linked, who has no sign-in email yet, and **Unlink Keycloak**. See [See who uses Keycloak sign-in, and unlink an account](admin#see-who-uses-keycloak-sign-in-and-unlink-an-account).
- When a single sign-on is refused, the sign-in page says only *CORE couldn't sign you in with single sign-on. Ask your administrator.*; the reason is in the audit log.
- A Keycloak sign-in does not ask for CORE's 2-step code: Keycloak's own checks count instead. Signing in with a password works as before, 2-step verification included.
- A backup restore and **Erase all data** keep this server's Keycloak sign-in settings.

### Settings & branding (0.82.1)
- The **Sign-in headline** box is gone from Admin panel → Settings & branding: the new sign-in page has no headline to show. The brand colour and the logo are unchanged.

### A new sign-in page (0.82)
- The **sign-in page** now looks like the rest of CORE: the same dark bar across the top, the light grey page and one white card with **Sign in**, your company's name, **Username**, **Password** and a **Sign in** button in your company's colour. The big slogan and the maroon and cream halves are gone. The 2-step code, recovery code, first-time setup and new-password screens use the same card. On a phone the card fills the screen under the bar. See [Sign in](getting-started#sign-in).
- Under the card, **Can't sign in?** says to ask your administrator to reset your password and, when your company has the IT Service Desk's public form on, links to it.
- Easier with a screen reader or the keyboard: a wrong password is read out and stays on screen under the button, **Show** is read as *Show password* (and says whether the password shows), the cursor starts in the first field (the code field on the code screen), and the focused field or button has a clear outline.

### A darker top bar, and no more module codes (0.81)
- The **top bar** is now a dark charcoal, so it stands apart from the light page below it; in dark mode it is a lighter slate than the page. Your company's colour shows in the line under a button you point at. The menus that open from the bar (Modules, Notifications, the one under your name) look as before. The **Chat** and **Help & guides** pages have the same bar.
- The codes **MOD-01**, **MOD-02**… are gone from the CORE home, the top of each module's side menu and Admin panel → Modules, and **INT-** and **TOOL-** from the integration and tool cards. Admin panel → Modules shows what each module is for instead.

### Chat on phones (0.80.1)
- On a phone, the **New chat** button on the Chat page is on screen again: the list of conversations was wider than the screen and pushed it off to the right. Long last messages now end in "…", as on a computer.

### Today on the CORE home (0.80)
- The big coloured banner at the top of the **CORE home** is now one short line, so your modules move up. It greets you by name with today's date, in Philippine time whatever your computer's clock says. See [Getting started](getting-started#walkthrough).
- If you keep attendance, the line shows where you stand (*Not clocked in*, *In since 8:44 AM · 3 h 10 min*, *Clocked out at 6:01 PM*) with a **Clock in** or **Clock out** button. It works exactly like the one on **My Home**. See [Clock in and out](employee#clock-in-and-out).
- Up to three links take you to what is waiting for you: **Approvals**, **Tasks due** (late ones in red) and **Ticket reply**, each with its number, and only when there is something.

### A clearer top bar (0.79)
- The buttons at the top right now say what they do: **Modules**, **Chat**, **Notifications** and **Help**, each with its icon, instead of five round buttons. Pointing at one, or reaching it with the **Tab** key, underlines it in your company's colour. The unread counts are small red numbers after the word. On a tablet or a small laptop only the icons show (point at one for its name). See [Getting started](getting-started#walkthrough).
- **Dark mode** moved into the menu under your name, on every screen. On a phone, **Help & guides** is in that menu too. See [Switch between light and dark](getting-started#switch-between-light-and-dark).
- Your picture in the top bar is a rounded square, set apart by a thin line.

### Fixes before the year-end event (0.78.1)
- **Attendance (DTR):** a record added with **+ Add record** is now saved for the employee you choose in the window. Before, it went to the employee the page was showing. HR: check records added by hand this month, before payroll.
- **Payslips** print and save as PDF in full again: the right edge (the last digits, **NET PAY**) was cut off.
- **Dark mode:** red buttons, error messages and the counts on the bell and chat are easier to read, and error messages stay on screen longer.
- **Event check-in on a phone:** the page tells a guest at once if the surname is missing or the number is not 4 digits, instead of sending them to the desk; switching to **Use email instead** keeps the surname.

### New pictures for the modules, and cleaner tiles (0.78)
- Every module, tool and integration has a new **two-tone picture** in your company's colours, on the CORE home (Cards and Compact), in the **modules** menu, at the top of each module's side menu, in Admin panel → Modules and on your profile. Six have a picture that says better what they do: **Sales & CRM** a handshake, **Projects** a task board, **Finance & Accounting** a calculator, **Procurement** a shopping cart, **CodeRabbit** a pull request and **PhilGEPS** a government building. The **Users & Access** shortcut no longer shares Human Resource Management's picture, and the **Admin panel** has a shield everywhere.
- The tiles are cleaner: no coloured stripe along their edge, and the integrations and tools follow your company's colours instead of a colour each. Pointing at a tile, or reaching it with the **Tab** key, now outlines it in your company's colour, tints it and lifts it slightly; with **Reduce motion** on, it does not move. *Coming soon* and locked tiles stay grey; **C-suite** keeps its gold. See [Getting started](getting-started#walkthrough).

## November 2026

### Chat (0.77)
- A **chat button** (a speech bubble) in the top bar of every module, beside the bell, with the number of messages you have not read. **Open chat** opens the **Chat page** in a tab of its own. Write to anyone with a CORE account, make a **group**, talk with your **project team** (one chat per project, for the people on its member list; its managers can let only themselves post), or ask the **HR office**, the **Payroll office** or the **IT Service Desk**, where whoever works there answers. Files and pictures (up to 4 per message, checked and kept encrypted), reactions, editing and removing your message for 15 minutes, muting, and reporting a message to the administrators, who cannot read conversations. Event staff accounts have no chat. Administrators set it up under **Admin panel → Chat**. See [Chatting in CORE](chat) and [Set up chat](admin#set-up-chat-and-decide-on-reported-messages).

### Check-in by first and last name, for anyone (0.76)
- Corp Comm YEP tool → **Event control** → **Switches** has **Guest check-in**: *Surname and mobile digits* (as before, and where every event starts) or *First and last name, anyone*. By name, guests type only their first and last name on the guest page: a name on the list checks that guest in; a name that is not there is **added at the door**, checked in at once with no approval, and waits for a table; a name two guests share goes to the desk. Anyone with the QR code can add themselves, so the switch says so, and turning it back stops it at once. Guests added at the door carry a badge in My queue, Find guest (with a filter), the room plan and their sheet (**Correct the name…**, **Remove from the list…**), are counted on Event control and are in the exports. The poster says what to type. See [The guest page](custom-app-events#the-guest-page).

### The CORE home starts in Compact (0.75.4)
- **Your modules** on the CORE home now starts in the **Compact** view on every screen (before, only on phones): every module at once as a tile. Choose **Cards** for the larger cards in a sliding row; if you already chose one, your choice is kept. See [Getting started](getting-started#walkthrough).

### A reception QR poster to download (0.75.3)
- Corp Comm YEP tool → **Event control** → **Reception QR sheet** now makes a poster: **A4 poster (easel)** or **A5 card (desk)**, as a **PDF** to print or a **PNG** for a screen, with the company, the event's name, date, time and venue, the QR code and how to check in. See [Running an event in Corp Comm YEP tool](custom-app-events).

### Corp Comm YEP tool moves to Tools (0.75.2)
- **Corp Comm YEP tool** is now under **Tools** on the CORE home and in the **modules** button at the top right, beside PDF Studio, instead of under **Your modules**. It shows only to the people who can open it. Nothing else changes: its menu, events, permissions and the switch in Admin panel → Modules stay the same. See [Running an event in Corp Comm YEP tool](custom-app-events).

### Company-wide forms slide on the CORE home (0.75.1)
- When there are more than 4 company-wide forms, **Forms & downloads** on the CORE home shows them as compact cards in a sliding row, like **Your modules** (swipe, or use the arrows or dots); **All** opens every one of them as a list you can search. Up to 4 still show as lists by category. See [Getting started](getting-started).

### Scan QR: scan a guest's invitation inside Corp Comm YEP tool (0.75)
- **Find guest** and **My queue** have a **Scan QR** button (on a phone, a round button at the bottom right). It reads the QR code in a guest's invitation with the phone's camera, on paper or on the guest's phone, and opens their sheet to **Check in** (and seat them, if they are yours). The guest's personal page no longer opens on the staff phone. **Keep scanning** reopens the scanner after each check-in, for the door. An old, revoked or reception QR code gets a plain message, never another guest. See [Scan a guest's invitation QR](custom-app-events#scan-a-guest-s-invitation-qr).

### CUSTOM APP is now Corp Comm YEP tool (0.74.4)
- The events module is renamed **Corp Comm YEP tool** (**YEP tool** on the compact home tiles), everywhere it is named: the home screen, the menu, Admin panel → Modules and Roles & permissions, the Service Desk's **Sending email** switch (**Use for Corp Comm YEP tool event emails**) and the guides. Nothing else changes: events, guests, seats, links already sent and permissions stay as they are. See [Running an event in Corp Comm YEP tool](custom-app-events).

### Formatted invitation text (0.74.2)
- **Event control → Invitations → Invitation settings…**: the **Opening text** uses the editor of task descriptions (bold, italics, links, lists, headings), and a new **Closing note** ends the invitation and the seat email (for example, that the email is sent automatically). **Preview** shows the email as it looks in an email program. See [Send the invitations](custom-app-events#send-the-invitations-super-administrator).

### Event emails have their own switch (0.74.1)
- **IT Service Desk → Settings → Sending email** has two switches: **Send replies by email** for the helpdesk and the Projects digest, and **Use for Corp Comm YEP tool event emails** for invitations and seat emails. Event invitations can go through Amazon SES from the event's own domain without the helpdesk's mail (from another domain) going through it and landing in spam. Settings saved before keep working as they did until changed. See [Set up email with Amazon SES](admin#set-up-email-with-amazon-ses).

### CUSTOM APP: invitations by email, seat on Yes, and check-in by the invitation (0.74)
- **Invitations**: from **Event control → Invitations**, every guest with an email address gets their own invitation, with a personal link as a button, as an address and as a QR code, from the event's own address. **Preview**, **Send a test…** to any address, **Send invitations**, and **Send again** (a new link) for one guest. Counts of waiting, sent, failed and opened invitations and the answers; guests without an email address are listed. See [Send the invitations](custom-app-events#send-the-invitations-super-administrator).
- **Seat on Yes**: on their link the guest answers **Yes, I will attend** or **No, I can't attend**, and can change it until replies close. On Yes their seat is reserved at once (the best table for them, its lowest open chair), shown on the page and emailed with the table, the seat and the QR code. Preferred guests keep their reserved seats; a reservation is never released by CORE except the one a guest's own Yes made. Guests who said Yes with no seat left, or No while holding a reservation, are in **Exceptions**. **Find guest** filters by the answer, and the guest sheet has **Reserve a seat…**, **Record Yes** and **Record No**. See [The guest's answer, and reserving their seat](custom-app-events#the-guest-s-answer-and-reserving-their-seat). (Since 0.85.3 a Yes no longer seats the guest by itself.)
- **Check in at the door** by the same link or its QR code: **Check in**, with no surname to type, then the table. See [Check in at the door with the invitation](custom-app-events#check-in-at-the-door-with-the-invitation).
- Administrators: [Set up email with Amazon SES](admin#set-up-email-with-amazon-ses), step by step, from verifying the domain in Cloudflare to testing with Gmail, Outlook and Yahoo.

### CUSTOM APP: groups, walk-ins and substitutes, seat emails, the exceptions inbox and the offline pack (0.73)
- **Seat a group together**: tick the guests who arrived together in **My queue** or **Find guest**, then **Seat together**; only tables with room for all of them are offered, and splitting them needs its own confirm. Guests of different staff members go to the Super Administrator. See [Seat a group together](custom-app-events#seat-a-group-together).
- **Add walk-in** and **Record substitute**: someone not on the list, or here instead of an invitee, goes to the Super Administrator, who approves (a substitute takes the invitee's seat in the same change) or does not admit them. See [Add a walk-in or record a substitute](custom-app-events#add-a-walk-in-or-record-a-substitute).
- **Seat emails** from the event's own address, sent after the seat is saved; a failed email never changes the seat, and **Resend** tries again. Email starts paused. See [Seat emails](custom-app-events#seat-emails).
- **Event control** now has the **Exceptions** inbox, *Needs approval* in the counts, a fuller health strip, **One by one…** moves, swapping seats on the room plan, moving a table's guests, the **Offline pack** to print and **Reconcile paper seating**. The printable seating plan draws the room as the room plan does, in black and white with table and chair numbers. See [Event control](custom-app-events#event-control-super-administrator) and [If the system is down](custom-app-events#if-the-system-is-down).

### CUSTOM APP: the guest page, My queue, recommendations and the room plan (0.72)
- Guests check themselves in on their phone: the reception QR opens the event's **guest page**, where they type their surname and the last 4 digits of their mobile (or their email) and then see their table and seat as soon as staff choose it. Anything the page cannot match gives a code to show at the desk; type it in **Find guest** to see what they typed and why, and **Clear cap and check in** in one tap. See [The guest page](custom-app-events#the-guest-page).
- Event staff land on **My queue**: their guests waiting for a table, oldest first with how long they have waited, kept up to date by itself. The guest sheet now recommends up to three tables, best first, with why (*Same industry: Banking, 3 of 6 seated*). See [Work from My queue](custom-app-events#work-from-my-queue).
- **Room plan**: the room as it stands, every table and chair, the stage and the tech booth; choose a waiting guest to see their best tables ringed, then a chair, then **Seat here**. It is on **Event control** too, with the event's health, **Staff and their queues** (**Move to…** for an absent staffer) and the reception QR sheet. See [Use the room plan](custom-app-events#use-the-room-plan).

### CUSTOM APP: events, check-in and seating (0.71)
- A new module, **CUSTOM APP**, for apps made for a client. Its first app, **Events**, runs an event's registration desk: **Find guest** (by name, company or ref), **Check in**, then a table and a chair in two taps on a phone; **Tables** with a meter of each table's chairs (*6 seated · 2 reserved · 2 free*); **Event control** with the counts, the switches, the exports (JSON, CSV) and a printable seating plan; **Setup** with the guest list import from CSV or Excel and its import check. A table never seats more than 10, and a preferred guest's reserved chair is kept until they arrive or the Super Administrator releases it. See [the events guide](custom-app-events).
- A new account type, **Event staff**, opens CUSTOM APP only. Each event has exactly one **Super Administrator**; being a CORE administrator gives no seating powers, only handing the Super Administrator over, with your password and a reason. CUSTOM APP starts off: an administrator turns it on under **Admin panel → Modules**. See [Turn a module on or off](admin#turn-a-module-on-or-off).
- **Backup & restore** keeps a live event's data as it is through a restore, **Erase all data** and the demo data, and a full backup leaves a live event's guest list out unless you tick to include it. See [Back up and restore](admin#back-up-and-restore).

### Document circulation: every downloadable form in one place (0.70)
- The company's downloadable forms (a leave application, a clearance, an equipment request, a quotation template) are now kept in **Document circulation**, with their form code, every earlier version and who uploaded each one. Each module has **Forms & downloads** in its side menu with the latest version of its forms, and the company-wide ones are at the bottom of the **CORE home**. See [Get a form](getting-started#get-a-form).
- Administrators keep every module's forms in **Admin panel → Document circulation**; by default the HR Manager, IT Asset Manager, Sales Manager and Project Manager keep their own module's, from **Document circulation** in its side menu. See [Keep the company's forms](admin#keep-the-company-s-forms-document-circulation).

### The side menu folds smoothly (0.69.1)
- On a computer or tablet, the **menu** button now folds the side menu to its icons, and opens it again, with a short, smooth movement instead of a jump; the words fade as it goes. If your computer is set to reduce motion, it changes at once as before. See [Open a module](getting-started#open-a-module).

### PhilGEPS on the roadmap (0.69)
- **Integrations** on the CORE home has a new card, **PhilGEPS**, marked **Coming soon**: bid notices from the Philippine Government Electronic Procurement System that match what the company sells, brought into **Sales & CRM** as bids with their deadlines and documents, and their award notices. It cannot be opened or set up yet. An administrator can hide it in **Admin panel → Modules → Coming soon**. See [Getting started](getting-started#walkthrough).

### Compact tiles all the same size (0.68.1)
- In the **Compact** view of the CORE home, every tile (modules, integrations and tools) is now the same height. Tiles show the module's short name, as the modules menu does (*HR Management*, *Projects*, *Documents*); point at a tile for its full name. See [Getting started](getting-started#walkthrough).

### PDF Studio exports Word, Excel, text and pictures (0.68)
- **PDF Studio** now exports more than PDFs. Under **Export → Format**, choose **Word**, **OpenDocument text**, **Rich Text**, **Web page**, **Markdown** or **Plain text** for a document to go on editing (paragraphs, headings, tables and pictures read back from the pages), **Excel** or **CSV** for the text in rows and columns with numbers as numbers, or **PNG**, **JPEG** or **SVG** pictures of each page. Your arrangement, changes and signatures go in. See [the PDF Studio guide](pdf-studio#export-as-word-excel-text-or-pictures).

### Document Management (0.67)
- A new module, **Document Management**, on the CORE home. Keep files in **My files** and company folders, with every version, check-out while you edit, and search by the words inside PDF and Office files. Share with people, account types, departments or everyone, and send links to people outside the company (view only, download with a limit, or upload links to collect files), with a password and an end date. CORE reads every file to tell what it really is: programs, scripts, web pages and Office files with macros are never accepted, and every file is stored encrypted. See [the Documents guide](documents).
- Administrators set which kinds of files are accepted, sizes and storage, the sharing and link rules and the trash in **Admin panel → Document control**, and see the links that work and refused uploads there. See [Set up Document control](admin#set-up-document-control).

### PDF Studio on your phone (0.66.1)
- **PDF Studio** works better on phones and small tablets. In the page editor, swipe to move around the page and tap where text, a tick, the date or your signature goes; the page keeps its place when you choose a tool or zoom, and has more room on the screen. Signing with a finger has a larger box. See [the PDF Studio guide](pdf-studio#add-text-white-out-highlights-ticks-and-dates).

### PDF Studio takes many more files, up to 100 MB (0.66)
- **PDF Studio** now takes files of up to 100 MB each (25 MB before), sent in pieces with a progress bar, and many more kinds: protected PDFs (it asks for the password; PDFs that only stop printing or copying just open), old Word, Excel and PowerPoint files (.doc, .xls, .ppt), RTF, TIFF scans of several pages, Outlook (.msg) and other e-mails (.eml), e-books (EPUB), code and data files (.json, .xml, .sql, .log…), Office files with macros and templates, and ZIPs of files (each one added). Scanned PDFs made of fax pictures now show instead of grey pages. See [the PDF Studio guide](pdf-studio#before-you-start).

### PDF pages that are one picture show again (0.65.2)
- A PDF page made of one big picture (a CV exported from a design tool, a page scanned at 300 dpi) showed as a grey page in **PDF Studio** and its page editor. It shows again. A picture in a format CORE cannot show (JPEG 2000, JBIG2, fax) is still grey, and the page editor now says so; it stays as it is in your PDF. See [the PDF Studio guide](pdf-studio).

### PDF Studio fixes (0.65.1)
- **Preview** opens the PDF again (it opened an empty tab). Excel numbers, amounts, dates and times now look as they do in Excel. Form answers and stamps on a PDF are kept. Turning a page turns what you added with it; **Page setup** keeps your arrangement; a character the PDF fonts do not have is reported when you export. The page editor zooms, keeps your work if you leave it, and shows typed signatures in their handwriting style. See [the PDF Studio guide](pdf-studio).

### Change text and sign PDFs (0.65)
- **PDF Studio** has a page editor (the pencil on a page): change the text on a page (the old words are taken out of the page, the new ones go where they were), add text, white-out, highlights, ticks, crosses, today's date and pictures, and sign. **Sign** lets you draw, type or upload your signature and place it on any page; the PDF can end with a signature record page, and **Verify a signed PDF** tells whether a file is exactly the one that was signed. Every page now shows as it looks. See [the PDF Studio guide](pdf-studio#change-the-text-on-a-page).

### PDF Studio, the first of the Tools (0.64)
- The CORE home has a new **Tools** area, under Integrations, for everyone. Its first tool, **PDF Studio**, turns Word, Excel, PowerPoint, OpenDocument, text, Markdown, CSV and HTML files and pictures into PDF, and puts PDFs together. Drop your files, arrange the pages of all of them in one place (drag, turn, remove, add blank pages), set the page size and margins, and download one PDF, or one per file or per page in a ZIP, with page numbers, a header, a footer or a watermark if you like. Your files are yours only and are deleted after 4 hours. See [the PDF Studio guide](pdf-studio).

### Show or hide what is coming soon (0.63)
- **Admin panel → Modules** has a **Coming soon** section: a switch for each module on the roadmap (Finance & Accounting, Procurement, Document Management, C-suite), each integration (Microsoft 365, Google Cloud, CodeRabbit) and Data replication. A hidden one is gone from the CORE home, the modules menu and the side menu for everyone until it is shown again; **Hide all** and **Show all** do them all at once. See [Show or hide what is coming soon](admin#show-or-hide-what-is-coming-soon).

### Automation rules (0.62)
- Under a project's **Automations**, project managers add **rules**: *when* something happens to a task (it is added, moves to a status, is assigned, gets a comment, becomes overdue, or its last subtask is done), *if* it matches some conditions, *then* CORE does it: move it, assign it, set its priority or due date, add a watcher, a comment or checklist items, notify someone, or create a follow-up task. Six examples to start from. Each run is in the **Run log**. See [Set up a rule](projects#set-up-a-rule-project-managers).

### Recurring tasks and the run log (0.61)
- A project has a new **Automations** tab. Project managers set up **recurring tasks**: CORE makes the task on a schedule (every working day, every week on the days you tick, a day of the month or its first or last working day), with the same assignee, checklist and due date each time, and skips it while the last one is still open. The **Run log** shows each time one ran: made, skipped or failed (managers are told of a failure). See [Make a task repeat on a schedule](projects#make-a-task-repeat-on-a-schedule-project-managers) and [Read the run log](projects#read-the-run-log).

### HR & Payroll is now Human Resource Management (0.60)
- The module is called **Human Resource Management** everywhere: the CORE home, the modules menu, its side menu, the Admin panel, Help and notifications. Nothing else changes: the same pages, records, payroll and permissions. See [the HR guide](hr).

### Export the timeline (0.59)
- A project's **Timeline** has **Export**: **Report (PDF)**, a landscape report with the Gantt chart and the schedule to print or save as PDF, or **Image (PNG)**, the chart as a picture. See [Export the timeline as a report or an image](projects#export-the-timeline-as-a-report-or-an-image).

### Replies and emoji reactions on comments (0.58)
- Comments on a task now read like a conversation: **Reply** keeps an answer under the comment it answers, in a thread; an emoji (👍 ❤️ 🎉 😄 🙏 👀 ✅ 🚀) can be added under any comment; your own comments can be edited. See [Comment on a task](projects#comment-on-a-task).

### Download all of a task's files as a ZIP (0.57)
- In **Project Management**, a task or milestone with two files or more has **Download all (.zip)**: every file in one compressed ZIP, named after the task (*LEA-12 files.zip*). See [Attach files to a task or a deliverable](projects#attach-files-to-a-task-or-a-deliverable).

### More kinds of files on tasks (0.56)
- Tasks and milestones in **Project Management** now take Word, Excel and PowerPoint files (.docx, .xlsx, .pptx), OpenDocument files (.odt, .ods, .odp), GIFs, and text and CSV files, besides PDFs and photos, up to 8 MB each. Each shows its kind on its icon. Programs, web pages, archives and macro-enabled files are still refused. See [Attach files to a task or a deliverable](projects#attach-files-to-a-task-or-a-deliverable).

### A scrolling list for many files (0.55)
- In **Project Management**, a task or milestone with more than five files keeps them in a list that scrolls inside the card, so the rest of the page stays close. See [Attach files to a task or a deliverable](projects#attach-files-to-a-task-or-a-deliverable).

### Previews of attached files (0.54)
- In **Project Management**, the files on a task or a milestone show a preview as their icon: a photo shows itself, a scanned PDF its first page. Click it to see it larger. See [Attach files to a task or a deliverable](projects#attach-files-to-a-task-or-a-deliverable).

### Drag and drop files onto a task (0.53)
- In **Project Management**, drop files from your computer on a task's **Files** card (or a milestone's files window) to attach them, several at once. A file CORE does not take is left out and named; the others are added. See [Attach files to a task or a deliverable](projects#attach-files-to-a-task-or-a-deliverable).

### Task keys and links to share (0.52)
- Each project has a **key** of three letters, its own or the first three letters of its name, and its tasks are named with it: **LEA-1**, **LEA-2**…. Every task has a link to share, `/t/LEA-12`: **Copy link** on the task. Existing tasks were renamed (*PRJ-0001-12* is now, for example, *LEA-12*), and their old names still open them. See [Share a link to a task](projects#share-a-link-to-a-task).

### Favorite projects (0.51)
- In **Project Management**, choose the **star** beside a project's name to make it a favorite. Your favorites lead the **Overview** as cards with their progress, health and next milestone, and are listed in the side menu. See [Keep your favorite projects at hand](projects#keep-your-favorite-projects-at-hand).

### Integration cards with a design (0.50)
- The **Integrations** cards on the CORE home each have their own colour, show CORE's mark linked to the service, and list what each will bring. See [Getting started](getting-started#walkthrough).

### Integrations on the CORE home (0.49)
- Under **Your modules**, a new **Integrations** area shows the services CORE will connect to, all coming soon: **Microsoft 365**, **Google Cloud** and **CodeRabbit**. See [Getting started](getting-started#walkthrough).

### Data replication on the roadmap (0.48)
- **IT Asset Management** has a **Data replication** item in its side menu, marked **Soon**: a second, up-to-date copy of the asset records in another location. It is not available yet; its page says what it will do. See [Data replication](it-assets#data-replication-coming-soon).

### Phones, tablets and small laptops (0.47)
- On a phone the CORE home now opens in the **Compact** view, two tiles a row even on the smallest phones. Choose **Cards** to go back to the larger cards; your choice is kept. See [Getting started](getting-started#walkthrough).
- On a small laptop or a tablet held sideways (up to about 1200 pixels wide) the side menu shows only its icons until you open it with the **menu** button, so lists and tables have more room. See [Open a module](getting-started#open-a-module).
- Windows (such as **New project**) never grow taller than the screen: the form scrolls and **Save** stays in view. On a tablet they open in the middle of the screen.
- Fixes for small screens: the top bar fits a 320-pixel phone; the **Reply | Internal note** switch on a ticket, the try-it table in **Payroll Setup** and the statuses table in the projects setup no longer run off the screen; long project names in **My work** wrap; the modules menu answers the arrow keys and **Escape**; contact emails, phone numbers and contract terms no longer break into many lines; a long file name keeps its extension (*.pdf*, *.docx*) when shortened.

### Compact view on the CORE home (0.46)
- **Your modules** has a **Cards | Compact** switch: **Compact** shows every module at once as small tiles in a grid, with the first figure of each and its pin star. See [Getting started](getting-started#walkthrough).

### A compact modules menu (0.45)
- The **modules** button at the top now shows every module at a glance, as small tiles: the ones you can open first (pinned ones leading), then the ones coming soon. **C-suite**, the executive dashboard, has a gold accent there and on the CORE home. See [Getting started](getting-started#walkthrough).

### A fuller projects demo (0.44)
- The demo data now has **26 projects** with about 260 tasks: most of them deliver the deals and contracts in the sales demo, so the portfolio, **Milestones**, the **Billing forecast**, the workload and **My work** look like a busy company. Three support contracts track time. Reload it under **Admin panel → Demo data**. See [the projects guide](projects#walkthrough).

### Documents on contracts (0.43)
- A contract in **Sales & CRM** now keeps its documents: upload the signed contract, annexes and amendments (PDF, scans or photos, Word or Excel, up to 8 MB each) under **Documents** on the contract, and download them from there. See [Keep a contract's documents](sales#keep-a-contract-s-documents).

### Who changed what, in Sales & CRM (0.42)
- The **History** of every deal, lead, account, contact, bid and contract now names the person behind each change, and an edit lists each field it changed with the old and new value (for example *Value: ₱2,850,000 → ₱3,100,000*). See [the Sales & CRM guide](sales).

### A fuller sales demo (0.41)
- The demo data now has a full **Sales & CRM** book to try things on: 30 organizations, 56 contacts, 47 deals in every stage, 25 leads, 10 bids, 16 contracts (some due for renewal) and their calls, meetings and tasks. Reload it under **Admin panel → Demo data**. See [Load or remove the demo data](admin#load-or-remove-the-demo-data).

### Pinned modules, and C-suite on the way (0.40)
- **Pin your modules**: the star on a module's card on the CORE home puts it first, and your pins follow you to every device. See [Pin your modules to the front](getting-started#pin-your-modules-to-the-front).
- **C-suite**, an executive dashboard with the key figures from every module on one page, is on the CORE home as *Coming soon*.

### Security fixes (0.39)
- A third security assessment of CORE: the **Security monitor** shows the account checks, devices and addresses only to those who manage accounts, feedback ignores hidden direction characters, and on the AWS server the off-server backups are sealed and checked before a restore, updates need the approved **production** step, and CORE cannot change its own program files. See [Watch the security monitor](admin#watch-the-security-monitor).

### Safer updates and backups (0.38)
- On the AWS server, CORE now copies its data **off the server every hour** and **checks every night** that the latest copy can be restored. **Admin panel → Security monitor** shows both. Before each update, the most-used journeys (leave approvals, payroll, the service desk, feedback, and every page on a phone) are tried in a real browser, and an update can be set to wait for a person's approval. See [Back up and restore](admin#back-up-and-restore).

### Feedback fixes (0.37)
- Responses, status changes and deletions of feedback are now in the **Audit log**, numbers are never reused, and a reply that also changes the status says both. The inbox search finds phrases in formatted feedback, and the inbox fits on narrower screens.

### Feedback form fixes (0.36)
- The **New feedback** and **Respond** forms are laid out in one column again, **Esc** while text is selected no longer closes the form, and lists in a response show properly.

### Formatting in feedback (0.35)
- **Send feedback** now has the same editor as project comments: write the **Details** with bold, numbered steps, links and small tables, from its bar or by typing **/**. Administrators' **Responses** use it too, and both show formatted. See [Send feedback](getting-started#send-feedback).

### A security monitor for administrators (0.34)
- **Admin panel → Security monitor** shows, for the last hour up to 30 days: **software status** checks (Node.js support dates, errors, memory, disk, backups, HTTPS, rate limits, 2-step verification), each with what to do; **API security** (refused requests by kind, network addresses to watch, the controls in force, the list of API addresses); **traffic** (requests and response times by route); and **user activity** (who is signed in now, people active today, this week and this month, sign-ins, what people worked on). It refreshes every minute, and a health check and a metrics export let an outside tool watch CORE too. See [the admin guide](admin#watch-the-security-monitor).

### Everyone has a profile, with a role in the company (0.32)
- **My profile**, under your name at the top right, shows your role in the company (such as *Software Engineer*), your account, your employment and which modules you can open. Click a colleague's name in a project, a task or a comment for their profile. The role is set by administrators and says *Employee* until then; the top bar now shows it instead of the account type. HR's *My Profile* page is now **My HR record**. See [the getting started guide](getting-started#see-your-profile-and-a-colleague-s) and, for administrators, [the admin guide](admin#set-someone-s-role-in-the-company).

### Moving pictures: GIFs for your picture and project icons (0.31)
- Your profile picture and a project's own icon can be an animated GIF (up to 1 MB): it is kept as it is and moves wherever it shows. If your device is set to reduce motion, GIFs show standing still. See [Add your profile picture](getting-started#add-your-profile-picture) and [the projects guide](projects#give-a-project-its-icon).

### Comments in the new editor (0.30)
- A task's comment box is now the same editor as the description: bold, lists, checklists, quotes, code and tables, as they will look. Type **@** to pick someone on the project to mention. **Ctrl+Enter** posts. See [the projects guide](projects#comment-on-a-task).

### A path at the top of every project and task (0.29)
- Above the title of a project's pages and its tasks, a path shows where you are (*Projects › project › Board › parent task › task*); each part is a link. On a task, the view you came from takes you back to it with your filters. The arrow beside the project's name goes to another project. See [the projects guide](projects#find-your-way-with-the-path-at-the-top).

### Tables you can change (0.28)
- In the description editor, click in a table: a bar over it adds rows above or below and columns left or right, and deletes rows and columns. Its **…** button, or a right-click on a cell, also moves rows and columns, aligns a column left, center or right, and deletes the table. **Ctrl+Z** undoes. See [the projects guide](projects#change-a-table-s-rows-and-columns).

### A new description editor (0.27)
- Task descriptions are written as they will look: no more marks like `**` or `- `. Format with the toolbar, the small menu over selected text, or **/** for headings, lists, checklists, tables, code and pictures. Click **Edit** next to **Description** to write in place on the task page; **Ctrl+Enter** saves. Pasted text keeps its formatting. See [the projects guide](projects#write-a-task-s-description).

### Your own project icons (0.26)
- A project's icon can be your own picture, such as the client's logo: **Edit** the project, then **Upload a picture…** under **Icon**. It shows beside the name everywhere; **Remove picture** goes back to the icon. See [the projects guide](projects#give-a-project-its-icon).

### No limit on files in tasks (0.25.1)
- A task (and a milestone) can have as many files as you need, and a task's description as many pictures: the limits of 5 files and 20 pictures are gone. Each file is still up to 5 MB, PDF or photo. See [the projects guide](projects#attach-files-to-a-task-or-a-deliverable).

### Projects are for their members (0.25)
- Every project is now seen only by the people on its member list, and by administrators. Project Managers and Sales Managers see the projects they are on, not all of them. Add people under **Members** in the project form, or with **Members** at the top of a project. The **Private project** switch is gone: every project works that way. See [the projects guide](projects#choose-who-sees-a-project).

### Task descriptions show the right layout (0.24.2)
- Lists inside lists, lists with empty lines between items, checklists and tables now show as written; bold with italic inside, links with brackets and pictures inside a sentence too. The toolbar has a **Checklist** button, **Heading** goes smaller on a second click, and Enter in a list inside a list goes back to the outer list. See [the projects guide](projects#write-a-task-s-description).

### Private projects (0.24)
- A project can be **Private**: only the people on its member list, and administrators, can see it. Pick the members right in the project form (**Members** under **Private project**), or with **Members** at the top of the project. Project Managers and others who see every project do not, unless they are added. See [the projects guide](projects#choose-who-sees-a-project).

### Notifications (0.23)
- A **bell** in the top bar, for everyone: its red number counts what you have not read. Choose it for your latest notifications, under *Today*, *Yesterday* and *Earlier*; choose one to open the request, payslip, ticket, task or record it is about. **Mark all read**, **Unread only**, and **See all** for the full list with a module filter. See [Getting started](getting-started#see-your-notifications).
- You are told when a request needs your approval and when yours is decided; when your payslip is ready; when equipment is assigned or supplies are issued to you; when a ticket is assigned to you, its requester replies, or an agent replies to or resolves your ticket; when you are made the owner of a sales record; when an administrator answers your feedback. Project Management's **For you** is in the bell too, and reading one in either place reads it in both.
- On a phone the panel fills the screen's width, and **Dark mode** moves into the menu under your name.

### Profile pictures (0.22)
- Everyone can add a small profile picture: choose your name at the top right, then **Add my picture**, and frame the photo. It shows instead of your initials across CORE. See [Getting started](getting-started#add-your-profile-picture). Administrators can remove one from **Users & Access** (see [the administrator's guide](admin#remove-someone-s-profile-picture)).

### Formatted task descriptions with pictures (0.21)
- A task's description has a formatting toolbar: headings, bold, italic, strikethrough, code, links, lists, quotes and lines, with **Preview**. Add pictures with the toolbar, by pasting a screenshot or by dragging one in. See [the projects guide](projects#write-a-task-s-description).

### Project icons (0.20)
- Each project can have its own icon: a picture from CORE's set on a colour, shown beside its name in every list, on its pages and on its tasks. Without one, a project shows the first letter of its name. See [the projects guide](projects#give-a-project-its-icon).

### Compact or comfortable project lists (0.19)
- **Projects**, **Milestones**, a project's **List** and **My work** have a **Comfortable** / **Compact** switch. Compact shows about a third more rows on a screen; CORE remembers your choice in this browser. See [the projects guide](projects#make-the-lists-compact-or-comfortable).

### Phones and tablets (0.18)
- Every screen fits a phone: nothing makes the page wider than the screen, and wide lists are cards on tablets and landscape phones too. Tabs and chips that scroll sideways fade at the edge, and the one you are on is in view. See [Getting started](getting-started#use-core-on-a-phone).
- Buttons, menu items, links and checkboxes are easier to tap (at least 44 px), inputs no longer make the phone zoom in, and small text is larger.
- Forms show every problem at once, at its field, with the field's name (*First name is required.*), and take you to the first one. Long forms keep **Save** at the bottom of a phone's screen; windows fit a phone turned sideways with their buttons in view.
- On a phone: a list's filters fold into one **Filters** button; tickets, tasks and CRM records show the conversation, description or details first; board columns scroll on their own; messages appear at the top of the screen.
- **Timesheet** on a phone: one day at a time, with a day picker. See [the projects guide](projects#fill-in-your-timesheet). The List's bulk bar becomes **Actions** and **×**. See [the projects guide](projects#change-many-tasks-at-once).
- **Roles & permissions** on a phone shows one account type at a time. See [the administrator's guide](admin#change-what-an-account-type-may-do). The payroll register shows a summary per employee with **Details**. See [the payroll guide](payroll#read-the-register).
- **Won** on a deal now asks you to confirm, like **Lost**. See [the sales guide](sales).
- Help & guides: a screenshot opens full size on a phone to look around in; the guide editor has **Write** and **Preview** tabs on a phone.
- Tapping is exact: a link's tap area grows only into free space, so a tap on a name or a title never opens its neighbour, and the List's checkboxes always tick. In **My work** and other task lists the whole row opens the task. See [Getting started](getting-started#use-core-on-a-phone).
- On a tablet and a phone turned sideways, wide lists are compact cards (the fields side by side, the buttons at the top right), the filters fold into **Filters**, messages appear at the top and long forms keep **Save** at the bottom. **Access grants** and **Contacts** no longer scroll sideways. The page's main button comes first on a phone.
- **Payroll Setup**: **Restore 2025 government rates** is under the tax tables, out of the Save bar; the tax brackets show their whole values on a tablet. See [the payroll guide](payroll#change-payroll-setup).
- Smaller fixes: **Settings & branding** marks the field to fix; an empty reply, note or activity marks its box; a single wrong field is no longer repeated in a red box; a disabled button always looks disabled.

### Workload removed (0.17.1)
- **Workload** is no longer in Project Management. Task sizes still weigh progress and the burn-up; My work, the Timesheet and time tracking work as before. See [the projects guide](projects).

### Projects: sizes instead of hours, time tracking only where needed, and the Timesheet (0.17)
- Tasks have a **size** instead of an hour estimate: *XS*, *S*, *M*, *L* or *XL* (shown as *M · Medium*), a rough idea of the effort. Set it on the task, in the **List** (also for many tasks at once) or when you add a task. Progress and the milestone burn-up weigh tasks by size when most have one, and the burn-up counts *effort points* or tasks, never hours. *Hours left* is gone. See [the projects guide](projects#size-a-task).
- Your hour estimates became sizes (up to 2 h *XS*, up to 8 h *S*, up to 24 h *M*, up to 48 h *L*, more *XL*), noted in each task's history. See [the projects guide](projects#questions).
- **Workload** shows a level for each person and week, *Light*, *Normal*, *Busy*, *Overloaded* or *On leave*, each with its own shape, instead of hours against capacity. Open a cell for its tasks, their sizes and the days behind the level. See [the projects guide](projects).
- **Time tracking is per project** and off unless a project manager turns it on (**Track time on this project** under **Edit**), for time-and-materials work or a client who asks for a timesheet. Only then does the project have a **Time** tab, logging on its tasks and a budget in hours. Projects that had time logged on them track time already. See [the projects guide](projects#turn-time-tracking-on-for-a-project).
- A weekly **Timesheet** in the Projects menu for everyone on a project that tracks time: a row per project and task, Monday to Sunday, with your DTR shown under it for comparison only. Project managers open their members' timesheets. See [the projects guide](projects#fill-in-your-timesheet).
- **Projects setup → Effort sizes**: reword what each size means for your teams. See [the projects guide](projects#change-the-projects-setup-project-managers).
- The CSV import reads a **Size** column, and still an **Estimate (h)** column, turned into sizes; the template has **Size**. See [the projects guide](projects#import-tasks-from-a-csv-file-project-managers).

### The Admin panel (0.16)
- Everything administrators look after is now in one place, the **Admin panel**: the **Admin panel** card on the CORE home, **Admin panel** at the end of every module's side menu, and in the modules menu. The **System** items in the module menus moved there; old links such as `#/settings` and `#/users` still work. See [the administrator's guide](admin) and [Getting started](getting-started#open-the-admin-panel-administrators).
- A **Dashboard**: accounts, who is signed in, 2-step adoption, failed sign-ins and locks, the audit log check, modules, feedback waiting, data size and the last backup. See [the administrator's guide](admin#the-dashboard).
- **Roles & permissions**: change what each account type may do, with the defaults marked and **Restore defaults**. Administrators always keep everything. See [the administrator's guide](admin#change-what-an-account-type-may-do).
- **Access grants**: the service desk, Sales & CRM and Projects access of each person in one table. See [the administrator's guide](admin#give-someone-the-service-desk-sales-crm-or-projects).
- **Modules**: turn a module off for the company; it disappears for everyone but administrators, and nothing is deleted. See [the administrator's guide](admin#turn-a-module-on-or-off).
- The **Settings center**: every setting in one searchable list with its default, the change history with **Undo**, and export and import of the company's settings. See [the administrator's guide](admin#find-any-setting-and-compare-it-with-the-default).
- **Branding**: the company's colour, logo and sign-in headline, on every page and the sign-in page. See [the administrator's guide](admin#change-the-brand-colour-and-logo).

### Projects: watchers, daily digest, bulk edit, files, milestones and billing forecast, CSV import (0.15)
- **Watch** a task to hear of its comments and of it being done or cancelled; you watch tasks you add, are assigned or comment on. See [the projects guide](projects#watch-a-task).
- A **daily digest** on My work, and by email once a working day when the company turns it on and outgoing email is set up: your overdue tasks, those due soon, milestones at risk in projects you manage, and unread For you. Turn the email off for yourself with **Email me a daily digest**. See [Getting started](getting-started#get-the-daily-digest-by-email) and [the projects guide](projects#set-up-the-daily-digest-project-managers).
- **Change many tasks at once** on the List: tick them, then set the status, assignee, milestone or priority, move their dates in working days, add or remove watchers, or delete them. See [the projects guide](projects#change-many-tasks-at-once).
- **Files** on tasks and milestones, and the **acceptance document** of a deliverable. See [the projects guide](projects#attach-files-to-a-task-or-a-deliverable).
- A **Milestones** tab on the portfolio, with each deliverable's amount and the **billing forecast** by month for Sales & CRM users. See [the projects guide](projects#see-milestones-and-the-billing-forecast-across-projects).
- **Import tasks** from a CSV file, with a template, column matching and a check before anything is saved. See [the projects guide](projects#import-tasks-from-a-csv-file-project-managers).

### Projects: For you, hours left, quick filters, templates and the burn-up (0.14)
- **For you** on **My work**: a task assigned to you, an @mention, a comment on your task, your task done or cancelled by someone else, and being added to a project. Similar ones share a line; the number next to My work includes the unread ones. See [Getting started](getting-started#see-your-project-tasks-my-work) and [the projects guide](projects#catch-up-on-what-concerns-you-for-you).
- **Hours left** on every task: the estimate less the hours logged, or set by hand on the task or when logging time. Tasks, the list and a project's overview show estimate, logged and left; **Workload** now plans the hours left, not the whole estimate. (Replaced by task sizes in 0.17: see [the projects guide](projects#size-a-task).)
- **Quick filters** on the board and the list (*Mine, Unassigned, Overdue, Due this week, Blocked, High & urgent*), a search on the board, and **saved views**, your own or shared with the project. See [the projects guide](projects#filter-the-board-or-list-quickly).
- **Project templates**: mark a project as a template, and start new projects from one with the dates moved in working days. Three starter templates come with CORE. See [the projects guide](projects#start-a-project-from-a-template).
- **Milestone burn-up** on a project's overview: scope, work done and the expected line. See [the projects guide](projects#read-the-milestone-burn-up).

### More demo projects (0.13.2)
- The demo data now has ten projects in every state: on hold, completed and cancelled ones, one off track, one with its own statuses, one with a WIP limit and one with a task linked to a service desk ticket. See [the projects guide](projects#walkthrough).

### Modules carousel (0.13.1)
- The CORE home shows **Your modules** in a sliding row, like the ATLAS home: swipe it on a phone, or use the arrows and dots. Modules coming soon are at the end of the row. See [Getting started](getting-started).

### Project Management (0.13)
- A new module, **Project Management**: projects with milestones and contract deliverables, a task board, a list, a timeline, time logs, and health worked out from the tasks. See [the projects guide](projects).
- **My work** lists the tasks assigned to you in every project you are on, and **My Home** shows them too. Anyone a project manager adds to a project can open it. See [Getting started](getting-started#see-your-project-tasks-my-work).
- A new account type, **Project Manager**, and **Projects access** per account. See [the administrator's guide](admin#give-someone-the-service-desk-sales-crm-or-projects).
- In Sales & CRM, **Start project** on a won deal or a contract, and its projects on the deal and contract pages. See [the sales guide](sales#start-a-project-from-a-won-deal).
- On a service desk ticket, **Add to a project** turns it into a task; both link to each other. See [the service desk guide](service-desk#add-a-ticket-to-a-project).

### Security fixes (0.12.1)
- **Restore backup** now asks for your password, and refuses a backup whose user accounts are not valid. See [the administrator's guide](admin#back-up-and-restore).
- The **Audit log** notice says *Keyed from entry N*: entries from there on are sealed with the server's key. See [the administrator's guide](admin#check-the-audit-log).

### Sign-in security (0.12)
- **2-step verification**: sign in with your password and a code from an authenticator app on your phone. Set it up under your name → **My security**, and keep the ten recovery codes it gives you. See [Getting started](getting-started#turn-on-2-step-verification).
- **My security** also lists where you are signed in, with **Sign out** for each device and **Sign out everywhere else**. See [Getting started](getting-started#see-where-you-are-signed-in).
- New passwords cannot be common ones or contain your username or name. Repeated wrong passwords lock a username for longer each time, and too many requests or failed sign-ins from one place are refused for a while.
- Administrators set who must use 2-step verification, how long sessions last and the limits in **Settings → Sign-in & security**, and can sign someone out everywhere or reset their 2-step verification in **Users & Access**. See [the administrator's guide](admin#set-the-sign-in-and-security-rules).

### Medical certificate rules (0.11.6)
- HR sets when a leave type needs a medical certificate: from a number of work days in one request (1 = every request), after a number of requests in a year or a month, or both. A sick leave filed without a required certificate is refused, with the reason. See [the HR guide](hr#set-when-a-medical-certificate-is-needed).
- The old setting carries over unchanged: Sick Leave *longer than 3 days* is now *from 4 days*. See [the employee guide](employee#attach-a-medical-certificate).

### New sign-in page (0.11.5)
- The sign-in page has a new look: CORE's maroon and gold beside the form, the same for first-run setup and for choosing a new password. Signing in works as before. See [Getting started](getting-started#sign-in).

### Sales & CRM checks (0.11.2 and 0.11.3)
- Two people editing the same record no longer overwrite each other: the second save is refused with a message to reload. See [the sales guide](sales).
- **Renew** on a contract links the renewal deal to the contract, and does not start a second one. Bids above the ABC are refused in every government procurement mode. Deals are closed as won or lost from the stage bar or the board, which always ask for the lost reason. See [the sales guide](sales).
- A contract with a renewal in progress shows *Renewal DL-… open*. Removing the demo data keeps your own sales records, and a demo organization they use stays as a real account.
- Errors on ticks, checklists and deletes are now shown; dialogs keep keyboard focus inside and close with Escape; CSV exports open correctly in Excel and cannot run formulas.

### Help & guides
- The **?** button in the top bar opens **Help & guides**: a guide for each job in CORE, with a walkthrough using the demo data, step-by-step tasks, every screen and common questions, and search across all of them. It opens on the guide for your job in the module you were in. See [Getting started](getting-started#get-help).
- Administrators can edit any guide for the company, add the company's own guides, and see when an update of CORE changes a guide they edited. See [the administrator's guide](admin#edit-a-help-guide).

### Year to date, locked payroll and personal data (0.11)
- **Payroll → Year to date**: each employee's totals for the year from finalized payslips, and the 13th month so far. Opening balances for pay before CORE or from a previous employer's BIR 2316. Employees see their own totals in **My Payslips**. See [the payroll guide](payroll) and [the employee guide](employee).
- A finalized payroll run is locked: it cannot be changed or deleted, only voided with a reason. See [the payroll guide](payroll).
- **Audit log** for administrators: sign-ins, changes to employees, pay, attendance, leave, payroll and settings, views of pay and full ID numbers, certificate openings, backups. See [the administrator's guide](admin).
- Government ID numbers and bank accounts are masked; **Show numbers** reveals them and is logged. A new **HR Staff** account type works without pay data. Medical certificates open for HR only, unless the approval flow lets approvers open them. See [the HR guide](hr) and [approving requests](approver).

### Holidays, holiday pay and night shift (0.10)
- **Human Resource Management → Holidays**: the 2026 and 2027 national holidays as proclaimed, plus Eid and local holidays added by HR. See [the HR guide](hr).
- Payroll pays regular holidays, special days, rest days and double holidays at the DOLE rates, with overtime on each, and a night shift differential from 10 PM to 6 AM. The rates are in **Payroll Setup**. See [the payroll guide](payroll).
- Leave and work-from-home requests skip holidays, so they use no leave credits on them. See [the employee guide](employee).

### Leave, work from home and official business (0.9)
- Requests go to your immediate supervisor first, then through the approval flow; supervisors decide in **Approvals**. Half days, official business, return for revision, and Leave Without Pay for days beyond your credits. See [the employee guide](employee) and [approving requests](approver).

### Sales & CRM (0.8)
- The **Sales & CRM** module: leads, accounts, contacts, the deal pipeline, public bids and contracts. See [the sales guide](sales).

### CORE (0.7)
- The ERP became **CORE**, with a home page of modules, a module switcher, dark mode and a design shared with the company's other systems. A Windows program, **CORE-ERP.exe**, runs CORE on one computer with its own data. See [Getting started](getting-started).

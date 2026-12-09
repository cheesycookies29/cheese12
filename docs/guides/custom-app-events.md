---
id: custom-app-events
title: Running an event in Corp Comm YEP tool
summary: For event staff, the event's Super Administrator and administrators: personal invitations by email with a QR code, the guest's Yes or No (an administrator then reserves the seat; CORE never seats anyone by itself), check-in at the door by the same link, Scan QR (staff scan the guest's invitation QR with the camera to open their sheet), My queue, the guest page guests check in on (by surname and mobile digits, by first and last name as on the guest list, or by picking their name from the list on a phone that scanned the reception QR, with walk-ins adding themselves), the room plan, finding and checking in a guest (also by the code the guest page gives), seating at a table and chair with recommended tables, seating a group together, walk-ins and substitutes, seat emails, Event control (the exceptions inbox, health, staff and their queues, switches, Generate QR (the reception QR and a sample guest page), exports, the printed plan and the offline pack, reconciling paper seating, handing over the Super Administrator), Setup (the room, tables, staff, the guest list import and its check), and what to do on the night if something fails.
roles: eventstaff, admin
apps: customapp
order: 45
---

## Before you start

**Corp Comm YEP tool** is CORE's module for apps made for a client. Its first app, **Events**, runs the registration desk of an event: the guest list, check-in, and seating by table and chair, within each table's chairs (up to 12 a table). Open it from **Tools** on the CORE home, or from the **modules** button at the top right, under **Tools**. Event staff accounts go straight to it when they sign in.

- **Event staff** sign in with a CORE account of the type *Event staff*. It opens Corp Comm YEP tool and nothing else, on **My queue**. Your administrator makes the account; the event's Super Administrator puts you on the event's staff and gives you your tables and guests.
- **Guests** get a personal **invitation** by email, with their own link and QR code. They answer **Yes** or **No** on it. A Yes does not seat them: the Super Administrator or an administrator reserves their seat, and CORE then emails them the table. On the night the same link (or its QR code) checks them in at the door. Guests can also check themselves in on their phone: they scan the reception QR code, which opens the event's **guest page** (*/event/…*), type their surname and the last 4 digits of their mobile (or their full email), and see their table as soon as it is chosen (the chair number is for staff only). If the Super Administrator switches **Guest check-in** to *First and last name (guest list)*, guests type only their first and last name as on their invitation: a name on the guest list checks in, and anyone else is sent to the registration desk with a code (see **The guest page**). With **Guest check-in** on *Pick your name from the list (venue QR only)*, a phone that scanned the reception QR types any part of the name and taps *SURNAME, First name* in the list as it narrows, or taps **I'm a walk-in**; every staff member gets a notification for each guest waiting for a table (see **Pick your name from the list**). Nobody needs an account for any of it.
- Each event has **exactly one Super Administrator**. They can do everything in that event: seat anyone anywhere, release reservations, set up the event and change its switches. Staff check in anyone, and seat only the guests and tables given to them. **CORE never seats a guest by itself**: every seat is chosen by a person.
- **Administrators** (CORE accounts that can manage Corp Comm YEP tool) create events (Corp Comm YEP tool → **Events** → **New event**), can hand the Super Administrator over to someone else, with their password and a reason, and **seat guests** in every event without being on its staff: they check guests in, seat, move, swap and send back any guest at any table, and reserve a seat for a guest who said Yes. My queue shows them every guest waiting. Releasing a reservation, the event's settings and switches, the guest list, approvals and Event control stay with the Super Administrator.
- Corp Comm YEP tool starts **off** for the company. An administrator turns it on under **Admin panel → Modules**.

The screens are made for a phone first: everything works at 390 pixels wide, buttons are large, and every count and badge says in words what its colour shows.

To try it with the demo data (**Admin panel → Demo data**), sign in as `eventlead.demo` (the Super Administrator of the demo event, *Demo Gala*) or `event.demo` (a staff member who owns tables 4 to 12), password `demo1234`. The demo has a walk-in and a substitute waiting for the Super Administrator, and its email is paused.

## Walkthrough

1. Sign in as `event.demo` on a phone. Corp Comm YEP tool opens on **My queue**: the bar at the top names the event and you and says how old the screen is (*Last updated 2 s ago*). Below it, **Waiting for table** lists the guests given to you who have checked in and have no seat yet, oldest first, each with their company, industry, class and how long they have waited (amber after 4 minutes, red after 8). Then **Checked in and seated**, and **Find guest**. The screen updates by itself every few seconds.

   ![My queue on a phone](custom-app-events-queue.jpg)

   Sign in as `eventlead.demo` and open **Events** in the side menu: the events you are part of, with how many guests are invited, checked in and waiting, and how many seats are left. Click **Demo Gala**.

   ![Events, with the demo event](custom-app-events-events.jpg)

2. **Find guest** opens. Type part of a name, a company or a guest's ref (*DEMO-0054*), or tap **Waiting for a table** to see who has arrived and has no seat yet. Each guest shows their class (*Preferred*, *Regular*, *Employee*) and where they are: *Not arrived*, *Waiting for a table*, *Seated: T5 S3* or *Reserved: T2 S4*.

   ![Find guest on a phone, showing guests waiting for a table](custom-app-events-find.jpg)

3. Tap a guest. Their sheet shows who they are, **Arrival** and **Seat**. A guest who has not arrived has a **Check in** button. Once checked in, the tables they may sit at are listed with a meter of their chairs: a filled dot is a seated guest, a ring a reservation, and beside it the same in words (*6 seated · 2 reserved · 2 free*).
4. Tap a table. Its chairs appear with the **first free chair already chosen**; taken chairs are crossed out. Tap **Seat at Table 5, seat 3**. That is two taps from the list of tables to a seated guest.

   ![The guest sheet: a table chosen, its first free chair ready to confirm](custom-app-events-sheet.jpg)

5. Open **Room plan** to see the room as it stands: the tech booth on one side, the stage on the other, every round table numbered from the stage, and every chair. An open chair is a hollow ring, a chair reserved for a guest who has not arrived is hatched, a seated guest is a solid chair with their initials, and the chair you choose gets a thick ring; the legend above the plan says so. Preferred tables are tinted gold, employee tables have a dashed edge, a full table says **FULL**, and tables that are not yours are faded and say **NOT YOURS**. Choose a guest under **Waiting for a seat**: their three best tables get a gold ring and a number (1 to 3), and tables they cannot sit at fade. On a computer you can also drag a waiting guest's name onto a table: they get its next open chair.

   ![The room plan with a guest chosen: three tables ranked](custom-app-events-room.jpg)

6. Choose a table (on the plan, or one of the recommendations beside it). Its chairs appear around it as large buttons (10 at most tables, up to 12), each saying who sits there (*Chair 4: Maria Santos, Northbay Bank*). Choose an open chair, then **Seat here**.

   ![A table's chairs on a phone, ready to seat a guest](custom-app-events-room-table.jpg)

7. Open **Tables** to see every table as a list, its type, its owner and its meter. A full table says **Full**.

   ![Tables](custom-app-events-tables.jpg)

8. A group arriving together: in **My queue** (or **Find guest**), tick the guests, then tap **Seat together (3)**. Only tables with room for all of them are offered, best first; tap one, then **Seat together at Table 5**.

   ![Three guests ticked in My queue, with the tables that fit them together](custom-app-events-group.jpg)

9. **Event control** (`eventlead.demo`) has the counts (*Invited · Checked in · Not yet arrived · Waiting for table · Needs approval · RSVP · Seats left*), the health of the event, the **Exceptions** inbox, the room plan, who has how many guests waiting, the switches, the reception QR sheet, the exports, the printable seating plan, the offline pack and **Reconcile paper seating**. It updates by itself, like My queue.

   ![Event control](custom-app-events-control.jpg)

   **Exceptions** lists everything that needs the Super Administrator: here the demo's walk-in and a substitute, shown as one seat changing hands (*Seat 3-5: Rafael Garcia replaces Maria Garcia*), each with **Approve…** and **Do not admit…**. Approving the substitute gives them the invitee's seat, or releases it.

   ![Approving a substitute from the exceptions inbox](custom-app-events-inbox.jpg)

10. The guest's side: the **guest page** on their phone. After they check in it says *You're checked in* with **PENDING SEATING** (*we're choosing your table*), and as soon as staff seat them it shows *Your table:* with **TABLE N** in large type, and their seat.

   ![The guest page on a phone, with the table](custom-app-events-guest.jpg)

11. **Invitations**, on Event control (`eventlead.demo`): how many invitations wait, went or failed, how many were opened, and the answers (*Yes*, *No*, *No reply*). Above the buttons, anything that would stop or spoil the invitations is said in words (here: the demo has no outgoing email, and its links would point to the demo computer). **Preview** shows the email as a guest gets it, with the QR code; **Send invitations** sends one to every guest with an email address who has none yet.

   ![Invitations on Event control](custom-app-events-invitations.jpg)

   ![The invitation, previewed](custom-app-events-invite-preview.jpg)

   The guest opens their link: their name, the event, and **Yes, I will attend** or **No, I can't attend**. To try it, make the demo event *Live* (**Setup → Event → Status**) and open */event/* and the demo event's code followed by *#i=demo-invitation-link-for-the-guides-0000001* (the one demo guest whose link is known).

   ![A guest's invitation on their phone](custom-app-events-invite.jpg)

   On **Yes** the page says *We will email your table*: CORE never seats a guest by itself. The guest waits in **Exceptions** until you (or an administrator) **Reserve a seat…** on their sheet; CORE then emails them their table, and their page shows it. The chair number is for staff only: guests never see it. Until replies close they can change their answer.

   ![After Yes: the table follows by email](custom-app-events-invite-yes.jpg)

12. **Setup** is where the Super Administrator imports the guest list, clears the import check, and sets up the event, its room, tables, industries and staff.

   ![Setup: the guest list and the import check](custom-app-events-setup.jpg)

## How to…

### Seat a guest

1. In **My queue**, tap the guest under **Waiting for table** (or find them in **Find guest**).
2. If they show **Not arrived**, tap **Check in**. A preferred guest with a reserved chair is seated at once: their table and chair are retrieved, and the sheet shows *Table 2, seat 4: Seated*.
3. Otherwise, the sheet shows up to three **Recommended** tables of yours, best first, each with why: *Same industry: Banking, 3 of 6 seated*, *Related: Insurance*, *4 seats left*. Guests meet people from their own or a related industry, and gaps are filled before new tables are started. **Other eligible tables** (folded) are your other tables the guest may sit at; **Not yours** lists other people's tables, to see, not to use.
4. Tap a table. The first free chair is chosen; tap another chair if the guest wants it.
5. Tap **Seat at Table N, seat M**. CORE checks the table, the chair and your authority at that moment, then saves it, and the sheet shows the seat. The recommendation is advice: any eligible table of yours is accepted.

### Seat a group together

When guests arrive together (colleagues from one company, a family), seat them at one table:

1. In **My queue**, tick each of them under **Waiting for table** (or, in **Find guest**, tick the guests who are waiting for a table). A bar appears: *3 guests selected*.
2. Tap **Seat together (3)**. CORE offers only tables with 3 free chairs or more, best first, with why (*Same industry: Banking*, *4 seats left*).
3. Tap a table, then **Seat together at Table 5**. All of them are seated in one change, each at the next free chair, or none of them is: if the table filled up meanwhile, the sheet says so and shows the tables that still fit.

If no table has room for all of them, the sheet says *No table has 3 free chairs together* and shows a split instead, the largest parts first (*Table 5: 2 guests · Table 6: 1 guest*). **Split group…** asks you to confirm, because they will not all sit together; nothing is split without it.

Guests of different staff members cannot be seated together by one of them: the sheet shows **Send group to Super Administrator**. The group then appears in the Super Administrator's **Exceptions** as *Seat together (3)*, and they seat it. Each guest keeps their own check-in and seat: moving one later moves only that guest.

### Add a walk-in or record a substitute

Nobody is admitted who is not on the list until the Super Administrator says so.

- **Add walk-in** (under **Find guest**, and on **My queue**): someone who is not on the list. Type their name, company and, if they have one, their email; add a note (*Says she is with Northbay Bank*). Tap **Send for approval**. They are not checked in yet, and cannot be seated.
- **Record substitute** (on the guest's sheet, for a guest who has not arrived): someone here instead of the invitee. Type the substitute's name and a note (*Pedro is unwell; his son Juan comes instead*), then **Send for approval**. Until it is approved, nothing changes: the invitee keeps their seat.

The Super Administrator sees both in **Event control → Exceptions** (a substitute as one seat changing hands: *Seat 3-4: Juan Reyes replaces Pedro Reyes*) and decides:

- **Approve…** a walk-in: choose the class they sit as (*Regular*, *Preferred* or *Employee*), their industry and an owner. They are checked in at once and wait for a table like anyone else.
- **Approve…** a substitute: the invitee's seat is given to the substitute in the same change (or **released**, if you choose so, and the substitute waits for a table). The invitee and the substitute never both hold a seat, and the invitee cannot check in afterwards.
- **Do not admit…**: with a reason.

Every step is in the guest's **History** with who did it and when, and in the audit log. As the Super Administrator, **Record substitute** approves it at once.

### Send the invitations (Super Administrator)

Each guest gets their own invitation by email: a button and the address of their personal link, and the same link as a QR code. The link is */event/* and the event's code, then *#i=* and a long code that is theirs alone. CORE keeps only a fingerprint of it, so nobody (staff included) can read a guest's link back.

Before the first invitation:

1. Outgoing email is set up for CORE under **IT Service Desk → Settings → Sending email**, with **Use for Corp Comm YEP tool event emails** ticked (with Amazon SES: see [Set up email with Amazon SES](admin#set-up-email-with-amazon-ses)). It is separate from the helpdesk's **Send replies by email**.
2. **Setup → Event**: **Email from** is the event's own address on the domain set up for email (for example *events@ltdc-core.com*), never the IT Service Desk's mailbox, and **Status** is *Live* (the links answer only while the event is live).
3. **Event control → Invitations → Invitation settings…**: the **Subject**, the **Opening text**, the **Time**, **Venue** and **Dress code** shown with the date, **Reply by** (Manila time, before the event), the **Closing note** (optional), Leave **Public address for the links** empty to use the address you are using CORE on (*https://ltdc-core.com*); the links then point there.

   The **Opening text** and the **Closing note** are written in the same editor as task descriptions: **bold**, *italics*, links, bulleted and numbered lists, headings, quotes and tables (type `/`, or use the toolbar). The email shows them formatted, its plain-text part (for email programs that show no formatting) as plain text, and the guest's page shows the opening text formatted too. The closing note ends both the invitation and the seat email, before the event's name: a good place for *This email is sent automatically. Please do not reply to it.* Pictures cannot be added.

   ![Invitation settings, with the opening text in the editor](custom-app-events-invite-settings.jpg)
4. **Preview** shows the email as a guest gets it, formatted as an email program shows it, with the plain-text version under it. **Send a test…** sends one now, from the event's address, to any address you type: try a Gmail, an Outlook and a Yahoo address, and check it arrives in the inbox with the QR code showing. The test's link does not work.
5. Turn email on: **Event control → Switches → Email paused: Off**.

Then **Send invitations (N)**: one invitation for every guest with an email address who has none yet. They go one at a time through the outbox; the counts move from *Waiting to go* to *Sent* (or *Failed*). While email is paused they wait.

- The box above the buttons says what would stop or spoil the invitations: no From address, the helpdesk mailbox as From, or an event not *Live* stop **Send invitations**; a From address on another domain than the site, or links that would point to an address guests cannot open (*http://localhost…*), are warnings.
- Guests with **no email address** are listed under the buttons. **Add email**, then send theirs; or tell them by phone.
- **Every guest's RSVP** lists each guest with their answer, their invitation and their seat. **Send again** (or **Send invitation again (new link)** on the guest's sheet) sends a new invitation with a **new link**: the link in the earlier email stops working, and their answer and seat stay as they are. **Revoke link** on the sheet stops a link at once (sent to a wrong address, forwarded).
- A failed invitation shows in **Exceptions** (*Invitation to … failed*): check the address, then send it again.

### The guest's answer, and reserving their seat

On their link the guest sees their name, the event (date and time, venue, dress code), the opening text and two buttons: **Yes, I will attend** and **No, I can't attend**. Until replies close (at **Reply by**, or when self check-in opens if that is earlier) they can **Change my answer** as often as they like.

- **Yes**: CORE records it and **does not seat them**: a person always chooses the seat. The page says *We will email your table*, an email thanks them and gives the QR code again, and the guest is in **Exceptions** (*… said Yes and has no seat yet*). The Super Administrator or an administrator opens them (or finds them with **Find guest → Said Yes**) and taps **Reserve a seat…**, chooses the table and chair, and **Reserve**. It is a **reservation**: it holds the chair until the night, counts toward the table's 10 and shows as *Reserved*. CORE then emails the guest their table (never the chair), and their page shows it.
- A **preferred guest** keeps the seat reserved for them; Yes only records that they are coming. A preferred guest without a reservation is in **Exceptions** like anyone else.
- Before version 0.85.3 an event could seat guests on Yes by itself (**Seat on Yes**). That switch is gone; seats it reserved are kept, and show as *Reserved: said Yes* on the room plan.
- **No**: a seat reserved by the old **Seat on Yes** is released at once. Any other reservation (a preferred guest's, or one you made) is **never released by CORE**: the guest is in **Exceptions** (*… said No and still holds …*) for you to release by hand if they are really not coming.
- Yes, then No, then Yes again never takes a chair.
- A guest who answered by phone: open them and **Record Yes** or **Record No** (the same rules).
- A guest's owner stays as it is; the answer is recorded in their **History** as *Answered the invitation, by The guest's invitation link*.

**Find guest** filters by the answer: **Said Yes**, **Said No**, **No reply**, **Not invited**. The counts on Event control add *RSVP: N yes* once invitations have gone.

### Check in at the door with the invitation

On the night, while **Self check-in open** is on and the window is open, the guest's link offers **Check in**, with no surname to type: the link proves who they are. Then it shows their table in large type, and their seat, as the guest page does. Staff scan the QR code with **Scan QR** inside Corp Comm YEP tool (see **Scan a guest's invitation QR**), not with the phone's own camera app: that would open the guest's personal page on the staff phone and keep their link in its history.

- A reserved seat becomes *Seated* at check-in. A guest with no seat yet waits for a table as usual, and can tap **Cancel my check-in** while they wait (see **The guest page**); the same link checks them in again.
- Checking in twice changes nothing. Before the doors open the link says check-in opens on the night.
- Everyone else uses the reception QR and their surname as before; a guest does not need to have answered to be checked in.
- A link that is revoked, replaced or mistyped gives the same desk code as the guest page (*Please contact the organisers and quote this code: R-1234*); type it in **Find guest** to see why.

### Scan a guest's invitation QR

**Scan QR** (the camera button) is on **Find guest** and **My queue**; on a phone it is the round **Scan QR** button at the bottom right, under your thumb. It reads the QR code in the guest's invitation email and opens their sheet, without opening the guest's own page.

1. Tap **Scan QR**. The first time, the phone asks whether CORE may use the camera: choose **Allow**.
2. Hold the guest's QR code inside the white square, about a hand's width from the phone. The code can be printed, or on the guest's phone screen: ask them to turn the brightness up all the way. Use **Light** in a dark room, where the phone has a torch, and **Switch camera** if the wrong camera opened.
3. When the code is read, the phone buzzes briefly (on phones that can) and the camera turns off. The guest's sheet opens: tap **Check in**. If the guest is yours (or you are the Super Administrator), choose their table as usual; if not, the sheet says *Not your guest*: check them in, and their owner seats them.
4. **Scan next** on the sheet opens the scanner again for the next guest.

![Scan QR on a phone: the guest's invitation QR coming into the square](custom-app-events-scan.jpg)

For the door, tick **Keep scanning** in the scanner: after **Check in** the sheet closes and the scanner opens again by itself. CORE remembers the choice on that phone.

What the scanner may say instead of opening a sheet:

| It says | What it means | What to do |
|---|---|---|
| *Already checked in at 7:12 PM by Sam* (on the sheet) | The guest came in before | Nothing to check in; help them to their table |
| *Walk-in or substitute: …* (on the sheet) | A substitute was recorded for this invitee | Read the line: the Super Administrator decides, or the substitute is checked in on their own sheet |
| *This invitation link was replaced (a newer one was sent)* | The invitation was sent again; only the newest email's QR works | Ask for the newest email, or use **Find guest** |
| *This invitation link was revoked* | The Super Administrator stopped that link | Use **Find guest**, or refer the guest to the Super Administrator |
| *That is the reception QR; scan the guest's invitation QR, or use Find guest* | The code on the reception poster, not the guest's own | Scan the guest's QR, or type their name |
| *Not an invitation for this event* | Another event's code, another site's, or not an invitation | Use **Find guest** |

None of these messages names a guest. **Find guest** (type the name) always works, with or without the camera: **Type the name in Find guest** in the scanner goes straight to the search box.

If the camera does not start, the scanner says why:

- **The camera is blocked for CORE** (you chose *Don't allow*, or it was turned off). On an **iPhone (Safari)**: tap **aA** in the address bar → **Website Settings** → **Camera** → **Allow**; if it stays blocked, **Settings → Safari → Camera → Allow**. On **Android (Chrome)**: tap the icon left of the address → **Permissions** (or **Site settings**) → **Camera** → **Allow**. Then tap **Try again**.
- **The camera is busy**: a video call or the camera app has it. Close that app, then **Try again**.
- **No camera found**: use a phone, or type the name.
- **The camera needs a secure address**: CORE was opened without *https://*. Open it at its https:// address (for the event, https://ltdc-core.com).

> **Tip:** The scanner turns the camera off as soon as it reads a code, when you close it (**Close**, **×** or the Escape key), or when you switch to another app.

### Seat emails

When a guest with an email address is seated, CORE emails them their table, and emails them again if their table changes. Guests are never told their chair number (staff see it, and the usher seats them), so a move to another chair at the same table sends nothing. The email goes from the event's own address (**Setup → Event → Email from**), never from the IT Service Desk's mailbox, through CORE's outgoing email (set up under **IT Service Desk → Settings → Sending email**).

- Email is **paused** for a new event. The Super Administrator turns it on under **Event control → Switches** (*Email paused: Off*), once the From address is set.
- The email is sent after the seat is saved, one at a time. A failed email never changes the seat or the check-in: the guest's sheet says *Seat email failed* and the seat is safe. **Resend** on the sheet (the guest's owner or the Super Administrator) sends it again; a failure also shows in **Exceptions** with **Resend**.
- A guest without an email address is simply told their table (their sheet says *No email address*).
- While email is paused, the guest page says *Screenshot this screen to show the usher* instead of *We have emailed your table to you*, and the sheet says to tell the guest their table.

### Use the room plan

**Room plan** (and the plan on **Event control**) shows the same seats as the lists, drawn as the room, and seats guests the same way.

- **Choose a guest** under **Waiting for a seat**: the plan rings and numbers their three best tables, and fades the tables they cannot sit at. The panel lists the same recommendations, with why.
- **Drag a name onto a table** (on a computer): pick up a guest under **Waiting for a seat** and drop them on a table. While you drag, their three best tables are ringed and the table under the pointer is outlined. CORE seats them at that table's **lowest-numbered open chair** (chairs reserved for guests who have not arrived are skipped) and says where: *Dara Tres: table 10, chair 3.* If two people drop guests on the same table at the same moment, each gets a different chair. A table the guest cannot use is not changed, and the panel says why: *Table 11 is full.*, the table belongs to another staff member (staff drop only onto their own tables; the Super Administrator onto any), or the guest's type does not fit it (*it is a preferred table and Dara Tres is a regular guest*). To choose the chair yourself, use the next step instead.
- **Choose a table**, then a chair (on the plan, or among the chair buttons beside it), then **Seat here**. This also works with the keyboard and on a phone, where names cannot be dragged.
- **Choose a taken chair** to see who sits there. For a chair reserved for a guest who has not arrived: **Arrived: seat now** (checks them in on that chair) and, for the Super Administrator, **Release reservation**. For a seated guest: **Move** (then choose the new chair, and **Move here**) or **Back to waiting**.
- **Zoom and move around**: **+** and **−** zoom, **Fit** shows the whole room; drag or scroll to move around once zoomed in, and Ctrl+scroll zooms. With the keyboard: click the plan, then the arrow keys move from table to table in the same row or column, **Enter** opens a table, **+** and **−** zoom and **1** fits the room.
- The plan updates by itself: a chair taken on another device shows within a few seconds. If someone took your chair meanwhile, the plan redraws and says so (*Chair 3 at table 5 was just taken on another device*): choose another.

To move a seated guest, open their sheet and tap **Move**, then choose the new table and chair: the old seat stays theirs until the new one is saved. **Send back to waiting** frees their chair. **Undo check-in** corrects a check-in made by mistake (their chair stays reserved for them). Any staff member can undo a check-in made on the guest's phone while they have no seat (a wrong name picked); anything else is for the guest's owner or the Super Administrator. The phone that checked in then says to see the registration desk.

### When a table fills up

Two people can choose the last chair of a table at the same moment. CORE saves one change at a time, so exactly one of them gets it. The other sees, on the same sheet with the guest still chosen, *Table 5 just filled. Updated options:* and the tables that still have room. Choose one of those.

If no table that the guest may sit at has a free chair, the sheet says so: **refer the guest to the Super Administrator**, who can open a table or change one. CORE never seats an eleventh guest at a table, and counts reservations of guests who have not arrived exactly like seated guests.

Other things the sheet may say, and what to do:

| It says | What happened | What to do |
|---|---|---|
| *That seat was just taken* | Someone took that chair first | Tap another chair |
| *This guest was seated or moved on another device* | Someone seated them meanwhile | Read where they are now; nothing to do |
| *This guest or table is not yours* | It belongs to another staff member | Ask its owner, or the Super Administrator |
| *…is no longer yours: the Super Administrator gave it to someone else* | The guest was moved to another staffer's queue while you had them open | Nothing to do; they are in the other person's queue |
| *This guest's reservation was released* | A preferred guest arrived after their reservation was released | Refer them to the Super Administrator |
| *The event is read only for now* | The Super Administrator turned on **Read only** | Wait, or work on paper |

### Work from My queue

**My queue** is where you start. It updates by itself; the bar at the top says *Last updated 2 s ago*, and if the connection drops for 15 seconds it turns amber and says *Reconnecting…* (it carries on by itself when the connection is back).

- **Waiting for table**: your guests who have arrived, oldest first. Tap one to seat them.
- If the Super Administrator gives one of your guests to someone else, the card greys out with *Moved to Maria's queue by the Super Administrator, 6:52 PM* for a few seconds before it leaves your list.
- When nobody is waiting, it says so, with your tables and their free seats: *No one is waiting for you. Your tables: 5, 6, 7 (14 seats left).*
- The Super Administrator's queue holds every guest who has no owner, preferred guests whose reservation was released and who have now arrived, and under **Needs a look** guests who verified again from another phone.
- **Sound** (since version 0.85.4): My queue and the room plan chime when a guest arrives in your **Waiting for table** list, and play a different chime when a seated guest moves to another table (yours too). The **Sound on** button in the bar turns it off (**Sound off**) on that device, and on again. Browsers play sound only after you have tapped or clicked the page once, so tap anywhere after opening it; a phone on silent stays silent.

### Help a guest who shows a code

When the guest page cannot check someone in (a typing mistake, a name not on the guest list, two guests it cannot tell apart, too many tries), it shows *Please see the registration desk and show this code: R-4821*. It never says why, so nobody can learn the guest list from it.

1. Type the code in **Find guest** (on My queue or the Find guest page).
2. CORE shows what the guest typed (the surname, and the last 2 of the digits; with check-in by name, the first name and the surname), the real reason, and the guests on the list with that surname.
3. Tap **Check in**. If the reason is the cap (more than 8 different wrong numbers for one surname in 15 minutes), the button is **Clear cap and check in**: one tap does both.
4. If it says *Name not on the guest list*, check the spelling with the guest (the name on their invitation), then look them up by name or company. Someone who really is not on the list: **Add walk-in**, for the Super Administrator to approve.
5. With **Guest check-in** on *Pick your name from the list*, CORE shows the name they picked (*They picked: Juan Dela Cruz from the list.*) or what they typed as a walk-in. *This guest is already checked in* means someone picked that name before: check who is who, then **Undo check-in** on the guest's sheet if the earlier check-in was wrong, and check the guest in. *The name picked on the phone is not one that works now* means the list was open too long: ask them to find their name again.

Codes are kept for 3 hours, and until CORE restarts; without the code, search by name.

### Find a guest at the desk

1. In **Find guest**, type part of the surname, the first name, the company or the ref (or a guest page code). Surnames are found with or without spaces and accents (*delacruz* finds *Dela Cruz*). A guest with their invitation at hand: tap **Scan QR** instead (see [Scan a guest's invitation QR](custom-app-events#scan-a-guest-s-invitation-qr)).
2. For your own guests, the sheet shows their mobile and email masked (*•••• 4417*), enough to confirm who they are without reading the number out. For others' guests you see their name, company, industry and table.
3. Anyone on the staff can **Check in** any guest. Seating is for the guest's owner (or the Super Administrator).
4. The list scrolls inside its box, so every guest can be reached: the first 100 show at once and more load as you scroll to the end (or tap **Show more**). Under the list, *Showing 100 of 162 guests* says how many there are; *All 162 guests shown* once every one is loaded. Typing a name or choosing a filter starts again at the top.

If the guest is not on the list, use **Add walk-in**; if they are here instead of an invitee, open the invitee and use **Record substitute** (see **Add a walk-in or record a substitute**). Both go to the Super Administrator to approve.

**Upload guest list** (Super Administrator) is under **Add walk-in** on Find guest: the same upload as **Setup → Guest list** (see **Import the guest list**), in a dialog, so late names can go in at the desk. Choose the CSV or Excel file, read the check, then **Add N guests**; the dialog closes and the list and counts refresh. If the upload leaves anything for the import check, the message says how many: clear them in **Setup → Import check**. Staff do not see the button.

![Upload guest list on Find guest](custom-app-events-find-upload.jpg)

**Export to Excel** and **Export to CSV** (Super Administrator) are at the foot of Find guest: they download the whole guest list, whatever the search and the filters above show, one row per guest with their ref, name, designation, company, industry, class, RSVP, email, mobile, owner, arrival (and when), table and seat, where they came from (the guest list, a walk-in, a substitute or added at the door) and whether they are still on the list. The Excel file opens with the header row frozen and filter buttons on it, and table and seat numbers as numbers; the CSV opens in Excel or Google Sheets too. A cell that starts like a formula (=, +, -, @) stays text. Every download is in the audit log. The same files, and the seating list, are under **Exports** in **Event control**. Staff do not see the buttons.

### Add, edit or remove a guest (Super Administrator)

For a change to one guest, there is no need to upload a file:

- **Add guest** (on **Find guest**, above **Upload guest list**): first name, surname, company, designation, industry, email, mobile, classification, owner and, if you use one, their Ref. They go on the list like an uploaded guest, not checked in yet, and their sheet opens. The same checks as an upload apply: a guest already on the list (the same Ref, or the same name and company) is not added twice, and the room must have a seat for them.
- **Edit details…** (on the guest's sheet, under **Details**): change the name, company, designation, industry, classification, email, mobile or **Desk only**. Email and mobile are shown masked: leave them blank to keep them, or type a new one. A seated guest's classification can change only to one their table takes: move them first.
- **Remove from the list…** (on the guest's sheet): the guest leaves every list and count. If they have a seat or a reserved chair, it is freed; if they are checked in, their phone says to see the registration desk. The change is in the event's history. **Add guest** (or an upload with them in it) puts them back, as the same guest.

- **Select**, then **Remove selected** (on **Find guest**, above the list): to take several guests off at once. Tap **Select**: every guest gets a tick box, and a red bar opens under the list. Tick guests (a tap on a name ticks it too), or tap **Select all** to tick every guest the search and filters find, including the ones further down a long list. **Remove selected** says how many, and how many seats are freed and guests checked in, then removes them all in one change, each as **Remove from the list…** would. A new search or filter unticks the guests it hides, so only guests you can see are removed. **Done** closes the bar.

Staff see none of these: they tell the Super Administrator.

![Add guest on Find guest](custom-app-events-find-add.jpg)

![Select guests on Find guest, with the Remove selected bar](custom-app-events-find-select.jpg)

### The guest page

Each event has its own guest page, */event/* and the event's code (shown on **Event control**). It answers only while the event is *live*.

- Before the window opens it says *Registration opens at 6:00 PM.* and takes nothing.
- Once it is open, the guest types their **surname** and the **last 4 digits of their mobile** (or taps **Use email instead** and types their full email). Spaces, hyphens, accents and *Jr.* do not matter; the surname must be the one on the list.
- A match checks them in at once: *You're checked in.* under the tag **PENDING SEATING**, and *We're choosing your table. This page updates by itself and plays a sound when your table is ready.* The page then updates by itself, and shows *Your table:* **TABLE N** in large type as soon as staff seat them (tagged **SEATED**). It greets the guest by name: *Welcome, Ms. Ana Dela Cruz.* for a guest with a title on the list (title, first name and surname), otherwise *Welcome, Ana.* It never shows the chair number: that is for staff, and the usher shows the guest to their chair, with *Keep this page open in your browser: if your table changes, it updates here.* After 4 minutes of waiting it adds *A staff member can help at the desk*. It keeps showing the table after a reload, and the last status while the phone is offline.
- **Sound** (since version 0.85.4): the page chimes and the phone vibrates (where it can) when the guest checks in, when their table is ready, and when staff move them to another table; it then says *Your table has changed.* under the new number. A phone on silent only vibrates, or does nothing.
- **Cancel my check-in**: while the page says **PENDING SEATING**, the guest can tap **Cancel my check-in**, then **Yes, cancel my check-in** (or **Keep me checked in**). A guest on the list shows as not arrived again and can check in again (**Check in again**); a walk-in who added themselves is taken off the list and can add themselves again. The page that checked in stops showing their status. Once staff have seated them it cannot be cancelled: the page shows the table. Their history says *Cancelled their check-in on their phone*.
- Anything else gives the desk code (see **Help a guest who shows a code**).
- Checking in again from another phone shows the same status, never a second check-in; the guest's sheet then says *Verified again from another device* (the Super Administrator taps **Seen**). **End it on every device** on the sheet (the guest's owner) stops the page on a lost phone.
- After the doors, with **Self check-in open** turned off, the page sends everyone to the desk.
- The guest page wears the **Legati** look, as on the Legati site: the event's name in Legati's serif on a Legati Green band with the Legati mark and rows of its gold chevrons, a small gold line that says what the page is for (*Guest check-in*, *Your table* once seated, *Your invitation* on an invitation link), and the card lifted over the band with a gold edge. Every guest page ends with *If this page does not work, please go to the registration desk.* and the Legati mark with *Legati webapp | powered by CORE*. The sample guest page on **Generate QR** shows the same look.

**Check-in by name.** When the Super Administrator sets **Event control → Switches → Guest check-in** to *First and last name (guest list)*, the page says *Type your first and last name as they appear on your invitation (the guest list).* and asks for the **First name** and the **Last name** only (the phone offers the name it knows), with the same window, switches, presence key and limits as before. The name is checked against the guest list you uploaded:

- **One guest on the list has that name**: they are checked in, as above (*You're checked in… We're choosing your table*, then **Table N**). Case, accents, extra spaces, hyphens and apostrophes do not matter (*jose maria* and *DELA-CRUZ* find *José María Dela Cruz*), but the name must be the one on the list: there is no "nearly".
- **No guest on the list has that name**: the desk code. The page says *Please see the registration desk and show this code: R-1234* and *We couldn't check you in with that name. The registration staff will look you up on the guest list and help you.* Nobody is added and nothing is saved. At the desk the code shows *Name not on the guest list*: check the spelling, find them by name, or **Add walk-in** for the Super Administrator to approve (see **Help a guest who shows a code**).
- **Two or more guests have that name**: the desk code, as for any failure (the page never says why). Check them in at the desk.
- A guest marked desk only, an invitee replaced by a substitute, a walk-in not yet approved, a guest not admitted or taken off the list: the desk code.
- Different first names typed for one surname count like wrong numbers: after 8 in 15 minutes that surname is paused (the cap), as for the mobile digits.

![The guest page in check-in by name, on a phone](custom-app-events-guest-name.jpg)

**Guests added at the door.** Until CORE 0.83.1 (December 2026), check-in by name added a name that was not on the list as a new guest, marked **Added at the door**. It no longer does; since 0.84 walk-ins who add themselves in pick mode (below) carry the same badge. Any such guests: they carry the badge in My queue, Find guest (with its own filter, **Added at the door**, shown while there are any), the room plan and their sheet. On the sheet, **Correct the name…** fixes a name typed oddly (the Super Administrator, or the guest's owner once given to someone), and **Remove from the list…** (the Super Administrator) takes a wrong entry off: they no longer count as here, and their phone says to see the desk. The exports carry them, with *Added at the door (guest page)* in the **Source** column of **Guests (CSV)**.

### Pick your name from the list (venue QR only)

When the Super Administrator sets **Event control → Switches → Guest check-in** to *Pick your name from the list (venue QR only)*, guests check in without typing digits, and walk-ins add themselves. It works **only on a phone that scanned the reception QR**: the switch needs the **presence key** (turn it on first and print the new reception QR or poster; the switch cannot be set without it, and the key cannot be turned off while it is set). A phone that opened the page any other way sees *Scan the QR code at the reception to check in.*, and anything it sends gets the desk code.

1. The page says *Check in* and *Type your name, then tap it in the list.* The guest types into **Your name**, and from the first letter a list under the box narrows to the names that match: **every guest on the list not yet checked in**, shown as *DELA CRUZ, Juan* (the surname in capitals), with the letters typed in bold. Any part of the name works, surname or first name, from the start of a word; case, accents, spaces, hyphens and apostrophes do not matter (*dela cruz*, *delacruz*, *Dela-Cruz* and *juan* all find *DELA CRUZ, Juan*), and each word typed narrows it further (*cruz ju*). Surname matches come first. At most 8 names show at a time; the line under the box says how many match (*12 names found. 4 more: keep typing.*). Two guests with the same name show their company: *SANTOS, Maria (Acme Corp)*. The phone does the narrowing, so it is instant even on slow Wi-Fi. **Anyone with the reception QR can find every name on the list**, so keep the QR inside the venue.
2. Never listed: a guest marked desk only, taken off the list, a walk-in or substitute waiting for approval, an invitee replaced by a substitute, or someone not admitted. A name that matches nobody says *No name matches. Check the spelling, or tap I'm a walk-in.* When there is nobody left to choose (everyone is here, or no guest list was uploaded to this event), the page says *There are no names to choose from. Tap I'm a walk-in, or go to the registration desk.*
3. The guest taps their name (or, with a keyboard, moves to it with the arrow keys and presses Enter); the page asks *Is this you?* with the name, **Yes, this is me** and **No, go back** (back to the search, what they typed still there). A list left open more than 10 minutes is fetched again before **Yes, this is me** is sent, so a guest who took their time is still checked in.
4. **Yes, this is me** checks them in: **PENDING SEATING** and *You're checked in, Juan. We're choosing your table. This page updates by itself and plays a sound when your table is ready.* Until they are seated they can tap **Cancel my check-in** (a wrong name picked, or leaving early). As soon as staff seat them the page shows *Your table:* **TABLE 5** and *Keep this page open in your browser: if your table changes, it updates here.* The chair number is never shown to the guest: the usher shows them to their chair.

![Pick your name: typing narrows the list to the names that match, on a phone](custom-app-events-pick.jpg)

![Is this you? Yes, this is me](custom-app-events-pick-confirm.jpg)

![Checked in: PENDING SEATING, until staff choose the table](custom-app-events-pick-pending.jpg)

![Seated: Your table, TABLE N (the chair is for staff only)](custom-app-events-pick-table.jpg)

**Walk-ins.** Under the list, **I'm a walk-in** opens a form: **Surname**, **First name** and **Company**, all needed, in plain letters (spaces and . , ' - & ( ) / are fine). **Check in as a walk-in** adds them to the event at once: checked in, approved automatically (no Super Administrator step), marked **Added at the door** with their company, in the Super Administrator's queue, waiting for a table; the page shows **PENDING SEATING**, then the table. Staff seat them like any guest, or the Super Administrator removes a wrong entry (**Remove from the list…** on their sheet).

- A name that is on the list and not checked in yet: *Your name is on the guest list. Choose it from the list.* with **Find my name** (back to the name search). Nothing is added.
- A name of a guest already here, a walk-in of the same name already added, a full event (as many guests here as chairs in use), or more walk-ins than the limits below: the desk code. Look-alike letters (full-width letters, ligatures) are read as the plain ones, so a listed name typed that way is still told to pick it; a first name or surname must be in Latin letters (accents are fine).

![I'm a walk-in: surname, first name and company](custom-app-events-pick-walkin.jpg)

**Staff are told.** Each guest who checks in on the guest page and waits for a table (a pick or a walk-in) sends a notification to the bell of **everyone on the event's staff and the Super Administrator**: *Juan DELA CRUZ (Northbay Bank) checked in on the guest page and is waiting for a table*, or *Walk-in Maria SANTOS (Acme Corp) is waiting for a table*. Tapping it opens the guest in **Find guest**, ready to seat. A guest is told about once. On a busy door, after 10 in a minute the rest of that minute come as one: *12 more guests checked in on the guest page and are waiting for a table*, which opens **Find guest → Waiting for a table**. Each person keeps the latest 60 of these; their other notifications are not pushed out. A preferred guest whose reserved chair is confirmed by the check-in is seated at once, so nobody is told.

![A staff member's bell: a guest waiting for a table](custom-app-events-pick-bell.jpg)

**A wrong name picked.** Anyone in the room could pick another guest's name. When the real guest comes to the desk with a code (*This guest is already checked in…*), open the guest and tap **Undo check-in**: any staff member can undo a check-in made on a phone while the guest has no seat (the owner or the Super Administrator for anything else). The phone that picked the name then says to see the registration desk (once: reloading the page or scanning the reception QR again shows the name search), the guest is listed again, and they pick their name (or you check them in). Every undo is in the audit log with its reason.

**Many wrong names at once.** If someone checked in many names that were not theirs (*… guests picked their name on the guest page in one minute* in Exceptions, or guests at the desk saying they are already checked in), use **Event control → Switches → Undo guest page check-ins since (Manila time)**: choose the time it started, tap **Undo check-ins…**. CORE first says how many it would undo; confirm to undo them in one change. Only check-ins made on the guest page since then are undone, of guests with no seat or only the reservation they already had (it goes back to reserved); guests staff seated since, and check-ins at the desk, are kept. Their phones say to see the desk, they show as not arrived, and they can pick their name again. Any staff member can do it; it is in the audit log with the count.

**Limits.** So that nobody can check in other people or flood the page from a phone, the page has limits per phone, per network address and for the whole event. A busy door, about 20 arrivals a minute all on the venue's Wi-Fi, stays well inside them:

| Limit | What happens past it |
|---|---|
| A phone: the name list 6 times in 15 minutes, 2 check-ins by pick, 2 walk-ins (a walk-in's surname also counts toward 8 different surnames in 15 minutes) | That phone gets the desk code |
| One network address: 40 new phones a minute, the name list 60 times a minute, 30 check-ins by pick a minute (300 in 15 minutes), 5 walk-ins in 15 minutes | The desk code until the minute (or 15 minutes) is over |
| The event: the name list asked for more than 4 times per guest on the list in an hour (at least 300 times) | The name list pauses (below) |
| The event: 10 walk-ins in 15 minutes | Walk-ins get the desk code |

A picked name works only on the phone that saw it, for 15 to 30 minutes; a phone that sends 8 that no longer work gets the desk code. Requests without the reception QR's key are answered like a refusal and change nothing.

**When the name list pauses.** If the name list is asked for far more often than guests arrive, it stops for 5 minutes: guests who open the page get the desk code (*The name list on the guest page is paused*) and are checked in there. The Super Administrator gets *The guest page name list is paused: someone may be copying the guest list* in their bell and at the top of **Exceptions**, with **Resume the name list** (one tap, at once). If it happens again, switch **Guest check-in** to another way (it applies at once); a new reception QR (the presence key off and on, after switching) shuts out phones that have the old one. **Exceptions** also says when more than 15 guests picked their name in one minute (with **Undo check-ins…**) and when more than 5 walk-ins added themselves in 10 minutes.

### Generate QR: the reception QR and a sample guest page

**Generate QR** (in the sidebar, under Corp Comm YEP tool) is the one place for the QR code guests scan at reception, and for trying the guest page yourself. It has three parts.

![Generate QR: the guest page right now, the reception QR code, and a sample guest page on a phone](custom-app-events-qr.jpg)

1. **Guest page right now** says whether a guest who scans now can check in: **Open**, **Not open yet** or **Closed**, and why. When a guest says the page shows *Please see the registration desk.* instead of the name search or the form, look here first: the event is not live, the self check-in window has not opened or has closed, **Self check-in** is off, or **Read only** is on. It says what to change (**To open it:**) with **Go there** to Setup or Event control, and which **Guest check-in** way the page uses.
2. **QR code for the reception** (the event's Super Administrator). Tap **Generate QR**:
   - With the **presence key** on (and always with *Pick your name from the list*), it asks *Generate a new QR code?* first: a new key is made and **every QR code and poster printed before stops working** (guests already checked in keep their page). The new code is shown **only now**: print it or download its poster before you leave the screen.
   - With the key off, it shows the QR code of the guest page's address; generating it again changes nothing.
   - Under the code: the poster (**A4 poster (easel)** or **A5 card (desk)**) in the **Legati** look, as on the guest page: the event's name in Legati's serif on a Legati Green band with the Legati mark and rows of its gold chevrons, the date, time and venue, the QR code on a card with a gold edge, what to type, the desk line and the address, and *Legati webapp | powered by CORE* at the foot. A long event name is set smaller so all of it fits. **Print** prints that poster, at the size chosen, and nothing else from the screen; **Download PDF** and **Download PNG** save it. The preview on the screen wears the same look. The **Reception QR sheet** that opens in Event control when the presence key is turned on prints the same poster.
   - Other staff see the screen but not the button: *Only the event's Super Administrator generates the reception QR code.*
3. **Sample guest page** shows, in a phone frame, exactly what a guest sees, in the way you choose (*Pick your name from the list*, *First and last name (guest list)* or *Surname and mobile digits*; the one set now is marked *(set now)*). Try it: in pick your name, type *dela* and tap *DELA CRUZ, Juan* (or tap **I'm a walk-in**); in the other ways, type any name and digits. The sample then stays at **PENDING SEATING**, as a guest sees it until staff seat them: nothing seats a guest by itself. The names in it are made up and **nothing is sent to CORE**: nobody is checked in and nothing is saved, whether the event is open or not. **Start over** begins again; **Open in a new tab** opens it full size (the sample's address, */event/sample*, never checks anyone in, so it is safe to show on a screen or send to a colleague).

The **Reception QR sheet** button on Event control is now **Generate QR**, which opens this tab. Turning on the presence key on Event control still shows the new key's QR sheet there, once.

### Event control (Super Administrator)

Event control updates by itself, like My queue: the bar at the top says how old it is.

The **counts**: *Invited* (the guest list), *Checked in*, *Not yet arrived*, *Waiting for table*, *Needs approval* (walk-ins and substitutes to decide), *Added at the door* (only while there are guests who added themselves on the guest page: walk-ins in pick mode, or names typed before guest-list check-in; they are counted in *Checked in* too), *RSVP* (once invitations have gone: yes, no, no reply, opened) and *Seats left* (with how many are seated and reserved).

**Invitations**: see **Send the invitations**.

**Health** shows the change number, the **save time** (how long the last saves took, the 95th percentile: act if it is above 250 ms), the **email outbox** (how many seat emails wait or failed), the age of the newest **5-minute copy** of the event (written on the server every 5 minutes while the event is live, the last 24 kept), **too many requests** (how often the event's screens or the guest page were slowed down in the last 15 minutes) and the **seating rules** check (run every minute while live). A problem with the rules shows as a red banner here and in the Security monitor: call the on-call developer. A banner also appears when the guest page has had more than 30 failed checks in 5 minutes: nobody is locked out, but guests with a code will come to the desk.

**Exceptions** is your inbox, oldest first:

| It says | What to do |
|---|---|
| *Walk-in: …* | **Approve…** (class, industry, owner) or **Do not admit…** |
| *Seat 3-4: Juan Reyes replaces Pedro Reyes* (a substitute) | **Approve…** (give them the seat, or release it) or **Do not admit…** |
| *No seat in scope: …* | The guest's owner has no table that can take them. **Open** the guest and seat them yourself, or give the guest (or a table) to someone else |
| *No eligible seat left for …* | Every table of their type is full. Open a table, change one, or seat them as another class |
| *… arrived after their reservation was released* | **Open** and seat them |
| *Seat together (3): …* | A group sent by staff whose guests have different owners. **Seat together** |
| *Guest page paused for the surname …* | Too many different wrong numbers (in check-in by name, first names) for one surname in 15 minutes. **Clear**, or clear it at the desk |
| *Seat email to … failed* | The seat is safe. Tell the guest, or **Resend** |
| *… said Yes and has no seat yet* | Every guest who says Yes and has no seat (CORE never seats on Yes). **Open**, then **Reserve a seat…**: CORE emails them the table. An administrator can do it too, from **Find guest** |
| *… said No and still holds …* | A reservation CORE never releases by itself. **Open** and **Release reservation** if they are not coming |
| *Invitation to … failed* | Check the address, then **Send again** |
| *… failed guest page checks in 5 minutes* | Nobody is locked out; guests with a code are helped at the desk |
| *The guest page name list is paused: someone may be copying the guest list* | Pick your name: too many surnames were asked for (see **Limits**). Guests get the desk code for 5 minutes; check them in at the desk. **Resume the name list** when it is safe; if it goes on, switch **Guest check-in** to another way |
| *… guests picked their name on the guest page in one minute* | More than 15 in a minute. If they are not all at the door, **Undo check-ins…** (Undo guest page check-ins since a time, under Switches) |
| *… walk-ins added themselves on the guest page in 10 minutes* | More than 5. Look at them in **Find guest → Added at the door**; remove anyone who should not be there |

The **room plan** on Event control works as on **Room plan**, for every table: choose a seated chair, then **Move** and an open chair to **transfer** the guest (*Move here*), or a seated guest's chair to **swap** them (*Swap seats*), **Back to waiting**, or, for a reserved chair, **Release reservation** (the confirm names the guest, the table and the chair). Every change shows on every device within a few seconds.

**Staff and their queues** shows each staff member's waiting guests, the longest wait, and when they last did anything. **All to…** gives all of one person's guests and tables to someone else at once (for example someone who is absent): their seats and check-ins stay as they are, and from that moment only the new owner (and you) can seat them. **One by one…** lists their waiting guests and their tables, each with its own **Move to…**.

**Tables: take out of use, or move their guests** (folded): a table with guests cannot be taken out of use (the button is greyed); **Move guests…** moves all of them to another table in one change, keeping their chair numbers where they are free, and can take the emptied table out of use at once.

**Switches** take effect on the next request, with no restart, and each change is in the audit log. Each asks you to confirm and says what it does:

- **Self check-in open**: lets guests check themselves in on the guest page while the event's window is open. It cannot be opened while the import check has issues, unless you acknowledge them.
- **Guest check-in**: how guests check in on the guest page. *Surname and mobile digits* (every event starts here): only guests on the list, by their surname and the last 4 digits of their mobile. *First and last name (guest list)*: the first and last name only, as on the invitation; **only names on the uploaded guest list check in**, and anyone else (or two guests with the same name) gets a code for the desk, where staff can add them as a walk-in for approval (see **The guest page**). A name is easier to know than mobile digits: anyone who knows a listed guest's name can check in as them, so if that happens, turn it back to *Surname and mobile digits*: the next check-in on every phone uses it. *Pick your name from the list (venue QR only)*: guests on a phone that scanned the reception QR type their name and tap it in a list of everyone on the list not yet here, and walk-ins add themselves (see **Pick your name from the list**). It needs the **presence key**: until the key is on, the choice is greyed with *Turn on the presence key below first*. Each choice says this beside it, and the confirm says it again. Print the poster again after changing it: it says what to type.

  ![Guest check-in on Event control, set to pick your name from the list (venue QR only)](custom-app-events-checkin-switch.jpg)
- **Email paused**: assignments are shown on screen and told by staff; messages wait.
- **Read only**: nobody can check in or seat anyone until it is turned off. Use it while you reconcile paper.
- **Refresh interval**: how often staff screens ask for changes (2,000 ms is 2 seconds); a guest's page waiting for a table asks half as often, and once seated a fifth as often. Raise it (for example to 4,000) if the server is slow: it applies on every screen's next request.
- **Presence key on the reception QR**: off unless decided after the load test (and needed for *Pick your name from the list*). When on, only a phone that scanned the reception QR printed with the key can check in; the key is shown once, in the QR sheet that opens when you turn it on: print it (or download its poster) then. Lost it? Open **Generate QR** and tap **Generate QR**: with the key on it makes a new key (after a confirm) and shows its QR code and poster. Every QR code and poster printed before stops working (guests already checked in keep their page), so replace them. While **Guest check-in** is on *Pick your name from the list* the key cannot be turned off: switch Guest check-in to another way first.

**Generate QR** (its own screen since 0.85, see **Generate QR**) makes the reception **poster** for the easel at reception, in the Legati look: choose **A4 poster (easel)** or **A5 card (desk)**, then **Print** (the poster itself, on paper of that size), **Download PDF** (to print, or to send to a print shop) or **Download PNG** (for a screen at the venue). The poster has *GUEST CHECK-IN* and the event's name on a Legati Green band, its date, time and venue, the QR code, *Scan with your phone camera* with what to type (*Type your surname and the last 4 digits of your mobile, then see your table on your phone.*, with **Guest check-in** by name *Type your first and last name, then see your table on your phone.*, or with pick your name *Scan, type your name, or tap I'm a walk-in.*), *If this page doesn't open, please go to the registration desk.*, the guest page's address, and *Legati webapp | powered by CORE*. With the presence key on, print or download the poster when the key is shown: the key is in the QR code and cannot be shown again (if printing fails, the sheet stays open so you can try again or download it). With the key on, **Generate QR** never shows a QR code without it (that one could not check anyone in): it makes a new key instead.

**Exports**: **Event export (JSON)** is the event's recovery copy (the format *customapp.event/1*, with its change number and a fingerprint); **Guests (Excel)** and **Seating (Excel)** are Excel workbooks (.xlsx) with a frozen header and filters, and **Guests (CSV)** and **Seating (CSV)** the same rows as CSV, which also open in Excel; **Printable seating plan** opens a page that prints cleanly: the room drawn as on the room plan, in black and white (the stage and tech booth, every table where it stands with its number, and its chairs with their numbers: a white chair is open, a hatched one reserved, a black one seated), then every table's chairs from 1 to its last, stamped *As of* the time it was made. **Offline pack (print)** is what the desk works from if CORE cannot be reached (see **If the system is down**). Every download is in the audit log. **Seating rules check** checks every rule at once (no table over its chairs, no chair or guest counted twice, exactly one Super Administrator).

![The offline pack: the room, then an A–Z list and a sheet per table and per staff member](custom-app-events-pack.jpg)

**Hand over the Super Administrator** (administrators): choose the new Super Administrator, give the reason, enter your password. The current one loses every power at that moment; there is never more than one.

### Set up an event (Super Administrator)

1. **Room and tables**: the event's tables were made from its room when it was created (for example 5 rows × 5 columns of 10 chairs, stage on the right). Table 1 is nearest the stage, and tables run top to bottom, column by column, away from it; chair 1 faces the stage, and chairs run clockwise. **Edit** a table to set its type (*Preferred*, *Regular*, *Employee*, *Mixed*), chairs (1 to 12) and owner. A table of 12 (or of fewer than the room's chairs per table) spaces its chairs evenly around it, on the plan, on the dial and on paper. A table with guests cannot be made smaller than them or taken out of use until they are moved. **Lay out the room again** works only while nobody has a seat.
2. **Staff**: tick the accounts on the event's staff and **Save staff**.
3. **Industries**: one per line, related ones after a colon (*Banking: Insurance, Real estate*); a relation is kept both ways.
4. **Event**: name, date, venue, the self check-in window (in Manila time), status (invitation links answer only while it is *Live*), **Email from** and **Reply-To** (the event's own address), and **Chair numbers** (every guest, preferred guests only, or tables only). **Mixed tables in use** lets anyone sit at tables marked *Mixed*. **Owners may release reservations** lets a table's owner release a reservation at their table; otherwise only you can.

### Delete an event (administrators)

**Setup → Delete this event**, at the bottom of Setup, removes the event and everything in it: its tables, guest list, seats, check-ins, history and queued emails. It cannot be undone, so download the guest list first (**Event control → Exports**) if you may need it.

1. The event must not be *Live*: set **Setup → Event → Status** to *Closed* (or *Draft* or *Archived*) and **Save**. While it is live, **Delete event…** is greyed.
2. Click **Delete event…**, type the event's name exactly as it is shown, and click **Delete event**. You are taken back to **Events**.

   ![Delete this event: the name typed to confirm](custom-app-events-delete.jpg)

Only those who can create events (administrators) see the button; the event's Super Administrator and staff with Event staff accounts do not. The deletion is in the audit log with how many guests and tables were removed (no guest's name). Hourly off-server backups still hold the event for as long as they are kept.

### Import the guest list (Super Administrator)

1. In **Setup → Guest list** (or **Find guest → Upload guest list**), click **Choose a file…** and pick the list, as CSV or Excel (.xlsx), up to 2,000 rows and 2 MB. The first row names the columns: *Ref*, *First name*, *Surname* (or *Name*), *Designation*, *Company*, *Industry*, *Email*, *Mobile*, *Classification* (preferred, regular, employee), *RSVP*, *Personnel* (the staff member's username), *Table* and *Seat* (a preferred guest's reserved chair).
2. Nothing is added yet. CORE shows what it read: new guests, guests to update, and anything to fix in the file first (an unknown classification, a table that does not exist, two guests for one chair, a table with more guests than chairs, more guests than the room seats). Fix those in the file and choose it again.
3. Click **Add N guests**. The whole list goes in at once.

Importing the list again updates guests by their *Ref*. Once the event is live, an import never changes anyone's check-in, seat or owner.

### Clear the import check (Super Administrator)

**Setup → Import check** lists guests self check-in could not tell apart or verify: two guests with the same surname and the same last 4 digits of their mobile, guests with no mobile and no email, possible duplicates, and industries not in the event's list. For each guest: **Add email**, **Add mobile**, or **Desk only** (they are checked in at the desk). **Acknowledge** accepts the rest. Self check-in stays closed until the list is clear or acknowledged.

### If the system is down

Keep calm: the paper pack and the export are the fallback, and nothing is lost by stopping.

**Before the doors**, the Super Administrator prints the **offline pack** (**Event control → Offline pack (print)**): the room drawn as on screen, an A–Z list of every guest with their table and chair, a sheet for each table (its chairs and who holds them) and a sheet for each staff member (their guests and tables). Every printed page says *as of* the time it was printed, so nobody works from an older sheet without knowing. Print it again closer to the doors if much has changed. Add `?standby=` and the standby address to the pack's address to print it on the desk card.

1. If CORE restarts, everyone is signed out: sign in again and you are back on your page.
2. If it stays down, work from the **offline pack**: each staff member seats only at their own tables (their own sheet), and writes down each arrival and seat with the time, on the line of the guest.
3. When CORE is back, the Super Administrator turns on **Read only** (nobody else changes anything meanwhile), opens **Event control → Reconcile paper seating** and types one line per paper entry: **time, ref, table, chair** (for example `19:05, DEMO-0054, 5, 3`; just the time and the ref for a check-in only). **Enter paper entries**.
4. Each line goes through the same rules as on screen. CORE says how many changes it entered and how many were already in. A line it cannot enter (the table is full, the chair was taken online, the guest was seated elsewhere online, the ref does not exist) comes back as a **card** saying why: nothing of it is entered, so paper can never overbook a table. Seat those guests on screen.
5. Entering the same sheet twice changes nothing the second time. Turn **Read only** off.

**The cards** (print them from here):

> **Easel card (under the QR code):** If this page doesn't open, please go to the registration desk.

> **Staff desk card:** Standby address: (written in by the on-call developer). If the app restarts you'll be signed out. Sign in again and you'll land back on your queue. If CORE cannot be reached, use the offline pack: seat only at your own tables, and write each arrival and seat with the time.

On the day (for the Super Administrator and the on-call developer; the on-call developer's printed runbook, with every server command, the load tests, the deploy freeze and the close-out, is `deploy/aws/EVENT-DAY.md` in CORE's repository):

- **Three hours before:** the deploy freeze is on; a fresh off-server backup is confirmed in the Security monitor; the standby is topped up; a test guest is checked in, seated (and their seat email arrives at the test address) and checked out again; the newest event export is under 5 minutes old and on the laptop; the offline pack is printed (every page stamped *as of*); staff devices are signed in, on the 4G hotspot, charged.
- **Doors:** turn on **Self check-in open**.
- **Act on any of these:** errors on event pages above 1% for 2 minutes; 2 failed uptime checks in a row; saving slower than 250 ms; a guest waiting for a table more than 3 minutes; more than 5 failed emails; the seating rules check not clean; under 1 GB of free disk.
- **Step down, one step at a time** (each can be undone, none needs a deploy): a slower refresh interval; **Email paused**; self check-in closed (the desk checks everyone in); paper by table owner with **Read only** on; the standby, then the paper and the newest export entered as commands.
- **If people check in as guests they are not** (check-in by name: a guest arrives to find *Verified again from another device*, or someone else already checked in under their name): switch **Event control → Switches → Guest check-in** back to *Surname and mobile digits*. It applies to the next check-in on every phone, with no restart; guests on the list carry on with their surname and digits, or at the desk. Print the poster again.
- **Never run RESTORE.md §1 while an event is `live`.** CORE's own **Restore a backup** screen keeps a live event's data as it is, but copying an older data file over the server would roll back every check-in.
- **Close:** turn self check-in off, download the final JSON and CSV exports, run an off-server backup, set the date the guest data is to be deleted.
- **The next morning:** lift the freeze, archive the export, hand it to the client, start the clock for deleting the guest data.

## Screens at a glance

| Screen | What it is for |
|---|---|
| **Events** | The events you are part of, with their counts; **New event** for administrators |
| **My queue** | Where Event staff start: your guests waiting for a table (oldest first, with how long; tick several to **Seat together**), those seated, Find guest, **Scan QR** and **Add walk-in**; it updates by itself |
| **Room plan** | The room with every table and chair; drag a waiting guest onto a table (next open chair), or choose a guest to see their best tables, then a chair, then **Seat here** |
| **Find guest** | Search by name, company or ref, filter by who is waiting, not arrived, seated or reserved, **Added at the door** (walk-ins who added themselves on the guest page, shown while there are any), and by the answer to the invitation (**Said Yes**, **Said No**, **No reply**, **Not invited**); tap a guest to check them in, seat them, reserve a seat or record a substitute; **Scan QR** reads a guest's invitation QR with the camera and opens their sheet; **Add walk-in** |
| **Tables** | Every table with its type, owner and meter of chairs; tap one for its chairs and who sits on them |
| **Event control** | The counts, health, the **Exceptions** inbox (walk-ins, substitutes, groups, guests with no seat, failed emails, answers that need you), **Invitations** (settings, preview, test, send, every guest's RSVP), the room plan (move, swap, release), staff and their queues (**All to…**, **One by one…**), tables out of use, the switches and the reception QR, the exports, the printable seating plan and the offline pack, **Reconcile paper seating**, the seating rules check, handing over the Super Administrator |
| **Generate QR** | Whether the guest page is open right now and why not; the reception QR code to print, with its posters (the Super Administrator generates it); a sample guest page to try each way of checking in, with made-up names |
| **Guest page** (*/event/…*) | Guests check themselves in on their phone (by surname and mobile digits, or by first and last name, as **Guest check-in** is set) and see their table; with their invitation link (*…#i=…*) they answer Yes or No, see their reserved seat, and check in at the door; no account |
| **Setup** | The guest list import and the import check, the event's details and window, the room and tables, industries and staff (the Super Administrator's), and **Delete this event** (administrators) |

## Questions

**Why can't I seat a guest who is on my screen?**
Seating is for the guest's owner and the table's owner. You can check anyone in; their owner or the Super Administrator seats them. This is the client's rule: every guest and table has at most one owner, and only the Super Administrator acts everywhere.

**Does a reservation run out if the guest is late?**
No. A preferred guest's reserved chair stays theirs until they arrive or the Super Administrator releases it, with a reason. Nothing is released by time.

**Two of us pressed Seat at the same time. Who got the chair?**
Whoever's request reached CORE first; the other saw the updated options. CORE checks the table, the chair and your authority immediately before it saves, one change at a time, so a table can never go over 10.

**I am a CORE administrator. What can I do in an event?**
Since version 0.85.3, seat guests in every event, without being on its staff: check them in, seat, move, swap and send back any guest at any table (the room plan's drag and drop too), and **Reserve a seat…** for a guest who said Yes. My queue shows you every guest waiting. Releasing a reservation (unless the event lets owners release), the event's settings and switches, the guest list, approvals and Event control stay with the Super Administrator, so that there is exactly one. You can hand that role over (to yourself too) under **Event control**; that is recorded in the audit log.

**Why does My queue not make a sound?**
Browsers play sound only after the page has been tapped or clicked once since it opened: tap anywhere on it. Check that the bar says **Sound on**, and that the device is not muted. Sound is set per device (since version 0.85.4).

**A guest's check-in disappeared before we seated them.**
Since version 0.85.4 a guest can cancel their own check-in on their phone while they wait (**Cancel my check-in**). Their sheet's history says *Cancelled their check-in on their phone*, and their *… is waiting for a table* notification leaves the bell; a walk-in who cancelled is taken off the list. They can check in again on the guest page, or you check them in at the desk.

**Why did a guest not get a seat when they said Yes?**
CORE never seats a guest by itself (since version 0.85.3): a Yes waits in **Exceptions** until the Super Administrator or an administrator reserves the seat, and CORE then emails the guest their table.

**What happens to the event if someone restores a backup?**
Nothing: while the server holds an event, **Admin panel → Backup & restore** keeps the event's guests, check-ins and seats as they are, and the full backup download leaves a live event's guest list out unless you tick to include it. Each event's own export is its recovery copy.

**A guest says the page will not take their number. What do I do?**
Ask for the code on their screen and type it in **Find guest**: you see what they typed and why it did not match (a different mobile on the list, a colleague with the same surname and digits, or too many tries). Check them in from there. The page never tells the guest the reason, on purpose.

**Can someone check a colleague in from home?**
Only while the window is open, and only with the colleague's surname and mobile digits; staff see *Verified again from another device* if the real guest then checks in too. With the presence key on, only a phone that scanned the QR at reception can check in.

**Why is a table ringed with a number on the plan?**
It is one of the three best tables for the guest you chose: same industry first, then a related industry, then any table with room, filling gaps before starting empty tables. You may choose any other eligible table.

**A guest's seat email failed. Is their seat still theirs?**
Yes. The seat and the check-in are saved before any email is sent, and nothing that happens to an email changes them. Tell the guest their table (or show them the guest page), and **Resend** when you can.

**Can someone seat a walk-in before the Super Administrator approves them?**
No. A walk-in or a substitute recorded at the desk is not checked in, and no table takes them, until the Super Administrator approves. The exception is pick your name (venue QR only): a walk-in who adds themselves on the guest page is approved automatically and waits for a table, marked **Added at the door** (as were names added by check-in by name before 0.83.1).

**Can a guest on the guest page see the whole guest list?**
With pick your name, yes: since 0.84.2 (December 2026) a phone that scanned the reception QR can search **every guest on the list not yet here** by typing (since 0.84.8; a drop-down before), as *SURNAME, First name* (the company only to tell two of a name apart), and nothing else about them: no mobile, email, table or industry. Anyone who has the reception QR (or a photo of it) sees the names, so keep the QR inside the venue; a new reception QR (the presence key off and on) shuts out the old one. Without the QR the page shows no names. In the other two ways of checking in, the guest page never shows the list.

**With check-in by name, can someone add themselves from home?**
No. Only a name on the uploaded guest list checks in; any other name gets the desk code and nothing is saved. Someone who knows a listed guest's name could check in as them while the window is open: the presence key (only phones that scanned the reception QR) narrows it to people in the room, and turning **Guest check-in** back to *Surname and mobile digits* stops it at once. Nobody is ever seated by the page: staff choose every table.

**A guest's name is not on the list. How do they get in?**
They show the desk code. Type it in **Find guest**: it says *Name not on the guest list* and what they typed. Check the spelling with them (the name on their invitation) and search by name or company; if they really are not on the list, **Add walk-in**: the Super Administrator approves them (or not) and they are seated like any guest.
With **Guest check-in** on *Pick your name from the list*, they tap **I'm a walk-in** on the page instead and are checked in at once, waiting for a table.

**Someone picked another guest's name. What do I do?**
The real guest gets the desk code (*This guest is already checked in*). Open the guest's sheet and tap **Undo check-in** (any staff member, while the guest has no seat): the phone that picked the name says to see the desk, and the real guest picks their name again or you check them in. If it keeps happening, switch **Guest check-in** to *Surname and mobile digits*: it applies at once.

**Two guests on the list have the same name. What happens with check-in by name?**
Both get the desk code; the name alone cannot tell them apart. Find them at the desk by name or company and check the right one in.

**Can paper seating overbook a table?**
No. The Super Administrator enters the paper sheets through the same rules as the screens; a line that would put an eleventh guest at a table (or a second guest on a chair) is not entered and comes back as a card to resolve.

**A guest lost their invitation email. Can I send them the same link?**
No: CORE keeps only a fingerprint of each link, never the link itself, so nobody can read it back. **Send again** sends a new link and QR code; the old one stops working. Their answer and seat stay as they are.

**Does a reserved seat run out?**
No. A reservation holds the chair until the guest arrives or you release it (a seat the old **Seat on Yes** made is released when the guest says No). A preferred guest's reservation is never released by CORE, whatever they answer.

**Two of us reserved the last chair at once. Who got it?**
Whoever's request reached CORE first; the other sees the updated options. A table never goes over its chairs.

**Why not scan the guest's QR with the phone's own camera?**
The phone's camera app opens the guest's personal page in your browser: their link stays in your history, and there is no staff screen. **Scan QR** finds the guest inside CORE and opens their sheet; the link is never opened or kept.

**Does a guest have to answer the invitation to be let in?**
No. The answer is for planning. On the night anyone on the list is checked in, by their invitation link or on the guest page or at the desk.

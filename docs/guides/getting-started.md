---
id: getting-started
title: Getting started with CORE
summary: Sign in (with your password or your company account through single sign-on), find your way around the modules, see your notifications, chat with colleagues, change your password, turn on 2-step verification, use CORE on a phone, and get help.
roles: admin, hr, hrstaff, payroll, it, support, sales, salesmgr, pm, employee, eventstaff
apps: home, system
order: 1
---

## Before you start

CORE is the ERP of Lancaster Technology and Development Corporation (LTDC). It is made of **modules**, one per part of the company's work:

| Module | What it is for |
|---|---|
| **Human Resource Management** | Employee records, time and attendance, leave and work-from-home requests, holidays and Philippine payroll. Every employee's self-service is here too: clock in, file a request, see payslips. |
| **IT Asset Management** | Laptops, devices and consumable stock: who holds what, and its history. Employees see the equipment assigned to them. |
| **IT Service Desk** | Support tickets from CORE, by email and from the public form. |
| **Sales & CRM** | Leads, accounts, contacts, the deal pipeline, public bids and contracts. |
| **Project Management** | Projects with milestones, a task board with sized tasks, a timeline, and a weekly timesheet for the projects that track time. Anyone who is on a project opens it here, and **My work** lists their tasks. |
| **Document Management** | Everyone's own files and the company's folders: versions, check-out, sharing inside the company and by link outside it (see [the Documents guide](documents)). |

You sign in once and move between modules without signing in again. What you see depends on your **account type** (for example *Employee*, *HR Manager* or *Sales Officer*): a module you may not use is shown locked.

You need:

- CORE's address. On the company network or the cloud server, IT gives you the link. On a computer with the Windows program, double-click **CORE-ERP.exe** and CORE opens in the browser.
- The username and temporary password an administrator gave you.

This guide is for everyone. The guide for your own job opens from **Help** in the top bar (see [Get help](#get-help)).

## Walkthrough

This tour uses the demo data. Sign in as `employee.demo` with the password `demo1234`. That is Juan Dela Cruz, a software engineer and team lead.

1. Open CORE. The sign-in page has the dark CORE bar across the top, as inside CORE, and one card in the middle with **Sign in** and your company's name. Type `employee.demo` under **Username** and `demo1234` under **Password**, then choose **Sign in**.

![The CORE sign-in page](getting-started-signin.jpg)

2. The **CORE home** appears at once, and its figures fill in a moment later. It starts with one line for today. On the left it greets you by your first name (a title such as *Ma.* or *Engr.* is skipped), with today's date, both in Philippine time. If you keep attendance, the middle says where you stand (*Not clocked in*, *In since 8:44 AM · 3 h 10 min*, *Clocked out at 6:01 PM*) with a **Clock in** or **Clock out** button, the same as on **My Home** (see [Clock in and out](employee#clock-in-and-out)). **Clock out** asks first, because you can clock in only once a day. If you forgot to clock out on an earlier day, the line says so (*You didn't clock out on Thu, Dec 10. Ask HR to correct that day's record.*) and you clock in for today as usual. If your attendance cannot be read (a lost connection), the line says *Couldn't load your attendance.* with **Try again** and a link to **My Home**. The line appears as soon as your attendance is read, without waiting for the figures on your modules; a figure that takes too long (about 8 seconds) is left out and its tile says what the module does. On the right, up to three links to what is waiting for you, each with its number: **Approvals** (requests for your decision), **Project tasks** (your open tasks in Projects; when some are past their due date, the number that are *overdue*, in red, and it opens **My work** at them), **Sales tasks** (your sales tasks due today or earlier, the *overdue* ones in red; it opens your activities in Sales & CRM), **Tickets for you** (for Service Desk agents: tickets assigned to you that wait on your reply) and **Ticket reply** (your own Service Desk tickets waiting on your answer). A link shows only when its number is above zero, so on a quiet day there are none. If a number cannot be read (a lost connection), its link stays without a number, so you can still open it, and **Couldn't count · Try again** asks again. Juan sees **Approvals** and **Project tasks**. If your company uploaded its logo, it is at the start of the line. On a phone the line stacks: the greeting, then your attendance across the screen, then the links. **Your modules** shows every module at once as small tiles in a grid, all the same size, each with its short name (*HR Management*, *IT Assets*, *Documents*), the figure that asks something of you on up to two lines (pending requests, low stock, tickets overdue or awaiting a reply, tasks due), or else its first figure (point at a tile to read all of it) (for Juan: his leave left, the equipment assigned to him, his open ticket; a figure that is zero is left out) and its star. Beside **Your modules**, *N of M available to you* counts the ones you can open. Modules you have pinned come first (see [Pin your modules to the front](#pin-your-modules-to-the-front)), then the other modules you may open, then the locked ones (*No access*). A module your company has turned off is not shown at all. A module you use for yourself says what it does for you: **HR Management** is *Your attendance, leave and payslips*, **IT Assets** is *The equipment assigned to you* and the **IT Service Desk** is *Ask IT for help, follow your tickets*. If you only read employee records (a project manager), **HR Management** is *The employee directory*. Each module has its own two-tone picture in your company's colours (a handshake for **Sales & CRM**, a task board for **Projects**); the same picture marks it in the modules menu and at the top of its side menu. Pointing at a tile, or reaching it with the **Tab** key, outlines it in your company's colour and lifts it slightly. If your browser is set to larger text, the CORE home follows it. When you come back to the CORE home with your browser's **Back** button, it is where you left it, with the tile or link you chose still selected. With the keyboard, the first **Tab** on any page offers **Skip to content**, past the top bar.

![The CORE home, with every module as a tile](getting-started-home.jpg)

For larger cards, choose **Cards** beside **Your modules**: each module gets a card with a few live figures (for an employee, **HR Management** shows the leave left and the latest payslip) and **Open** with its name (a locked card says *No access · ask your administrator*). The cards sit in one row that slides sideways: swipe it on a phone, or use the arrows or dots beside **Your modules** (or the arrow keys once the row is selected). **Compact** brings the tiles back, and also shows the company's forms as small tiles. The CORE home starts in **Compact**; once you choose, your choice is kept in this browser.

![The CORE home with the larger cards](getting-started-compact.jpg)

At the end of the page, **Coming to CORE** is one row of what is on the roadmap and cannot be opened yet: the modules still in development (such as **C-suite**, the executive dashboard) and the services CORE will connect to: **Microsoft 365** (sign-in, Outlook and Teams), **Google Cloud** (sign-in, Google Drive and Cloud Storage), **CodeRabbit** (AI code review on project tasks) and **PhilGEPS** (government bid notices brought into Sales & CRM). Each says what it will do. The row is open the first time you see the CORE home and folded after that: choose **Coming to CORE** to open or fold it, and it stays the way you leave it in that browser. An administrator can hide any of them (see [the administrator's guide](admin)).

![Coming to CORE, at the end of the CORE home](getting-started-integrations.jpg)

Below your modules, **Tools** holds what anyone can use, whatever their module. **PDF Studio** turns Word, Excel, PowerPoint, OpenDocument, text, CSV files and pictures into PDF, puts PDFs together, and lets you arrange, turn and remove pages before you download the result (see [the PDF Studio guide](pdf-studio)). It is also in the **modules** button at the top right, under **Tools**. **Corp Comm YEP tool** (event invitations, check-in and seating) is under **Tools** too, for the people who run events: event staff, the event's Super Administrator and administrators (see [Running an event in Corp Comm YEP tool](custom-app-events)), with the live check-in figures of the events it runs. An event staff account, whose only work is the YEP tool, finds it first, under **Your tools**. An account that can open nothing is told so, with whom to ask.

![Tools on the CORE home](getting-started-tools.jpg)

3. Choose the **HR Management** tile (or, in **Cards**, the **Human Resource Management** card). The module opens on your own page, **My Home**.
4. Look at the left: the **side menu** of the module. At the top is the module's name (*Human Resource Management*). Under **My account** are your own pages. Juan also sees **Approvals**, because he supervises two people. At the bottom is **Send feedback**.

![A module: the side menu on the left, and the top bar](getting-started-module.jpg)

5. Look at the top bar. On the right are, in order: **Modules** (a grid of squares), **Chat** (a speech bubble), **Notifications** (a bell) and **Help** (a question mark), each an icon and its word, then, after a thin line, your picture and name. Pointing at one underlines it in your company's colour. On a narrower screen, such as a tablet or a small laptop, only the icons show (point at one for its name), and on a phone **Help** moves into the menu under your name. **Dark mode** is in that menu too.

   With a mouse, rest the pointer on **Modules**, **Chat**, **Notifications** or your name and its menu opens; move away and it closes a moment later (you can cross from the button into the menu). Clicking works too: a clicked menu stays open until you choose something, click elsewhere or press Escape, and so does one you click or type in. On a touch screen, tap them. Menus fade in and out; with *Reduce motion* turned on in your device's settings they simply appear.
6. Choose **Modules**. The menu shows every CORE module as a small tile, three across: the ones you can open first (your pinned ones leading, with a star), then the ones you have no access to and the ones coming soon, greyed out. **C-suite**, the executive dashboard, has a gold picture and name. Choose a tile to switch to that module, or **CORE home** at the bottom.

![The modules menu](getting-started-modules.jpg)

7. Choose **Notifications**. The red number beside it is how many notifications Juan has not read: requests from his team waiting for his approval, and comments and a task on the LMS project. Unread ones are in bold with a dot. Press Escape (or choose **Notifications** again) to close it. See [See your notifications](#see-your-notifications).

![The notifications panel, open from Notifications in the top bar](getting-started-notifications.jpg)

8. Choose your name at the top right. The menu shows your picture (or your initials), your role in the company and username, **My profile**, **Add my picture**, **Dark mode**, **Send feedback**, **My security**, **Change password** and **Sign out**. On a phone it also has **Help & guides**.

![The menu under your name](getting-started-user-menu.jpg)

9. Choose **Sign out**. You are back on the sign-in page.

## How to…

### Sign in

1. Open CORE's address. The sign-in page opens with the cursor already in **Username**.
2. Type your **Username** and **Password**. **Show** shows the password as you type it; **Hide** hides it again. Your browser or password manager can fill both in.
3. Choose **Sign in** (or press **Enter**).

If the username or password is wrong, a message in red appears under **Sign in** and stays there until you try again. Under the card, **Can't sign in?** reminds you that your administrator resets passwords and, when your company has the IT Service Desk's public form on, links to it (**contact the IT Service Desk**).

The CORE home opens. The first time, CORE asks you to choose your own password: type the temporary one, then a new one of at least 8 characters twice, and choose **Save and continue**. CORE refuses common passwords (such as *password123*) and passwords that contain your username or name.

If you use 2-step verification, CORE then shows **Enter your code**: open your authenticator app, type the 6-digit code it shows for **CORE ERP** and choose **Verify and sign in**. Without your phone, choose **Lost your phone? Use a recovery code** and type one of your recovery codes. **Back to sign in** returns to the password. After too many wrong codes, or when the code screen has been open too long, CORE goes back to **Sign in** and says why under the button.

If your company requires 2-step verification and you have not set it up, CORE shows **Set up 2-step verification** right after your password. Follow [Turn on 2-step verification](#turn-on-2-step-verification) from step 3; **Sign out** leaves it for later, but CORE stays closed until it is done.

> **Note:** After 5 wrong passwords, your username is locked for 5 minutes, then 15, then an hour if the wrong passwords continue. Every sign-in, and every failed one, is recorded in the audit log.

### Sign in with your company account (single sign-on)

When your company has set up single sign-on (Keycloak), the sign-in page shows a button with a key above the username, with the words your company chose (for example **Sign in with LTDC ID**; otherwise **Sign in with Keycloak**). You can use your company account there instead of your CORE password. It is optional: your username and password keep working too.

1. Open CORE's address and choose the button with the key.
2. Your company's sign-in page opens. Sign in there as your company asks (your work email or username and password, and a code or security key if it asks for one). If you signed in there a moment ago, it may send you straight back.
3. You come back to CORE, signed in. The CORE home opens.

![The sign-in page with the single sign-on button](getting-started-signin-keycloak.jpg)

CORE does not ask for its own 2-step code after a single sign-on: your company's sign-in checks count instead. The first time, CORE finds your account by the sign-in email your administrator gave it (your email in the company account, which must be verified there) and remembers your company account from then on.

If it does not work, CORE says so in red under the card: *CORE couldn't sign you in with single sign-on. Ask your administrator.* (your administrator can see why), or *The single sign-on took too long, or was started in another window. Try again.* You can always sign in with your username and password instead.

### Open a module

1. On the CORE home, choose the module's tile (or **Open** on its card, in **Cards**). Or, from anywhere, choose the **modules** button at the top right and pick the module.
2. The module opens on its first page. Its pages are in the side menu on the left.

On a small laptop or a tablet held sideways the side menu shows only its icons, so the page has room for its tables: point at an icon to see its name, or choose the **menu** button (three lines) at the top left to show the names. Choose it again to fold it back. CORE remembers your choice in this browser.

To go back to the CORE home, choose the CORE logo at the top left, or **CORE home** in the modules menu.

### Pin your modules to the front

The modules you use most can come first on your CORE home.

1. On the CORE home, choose the **star** at the top right of a module's tile or card. The star fills in and the card moves to the front of **Your modules**.
2. Pin as many as you like: pinned modules come first, in the order you pinned them.
3. To unpin one, choose its filled star. It goes back to its usual place.

Your pins are kept with your account, so they are the same on your phone and on any computer you sign in on. Only modules you may open can be pinned; one coming soon (under **Coming to CORE**) cannot.

### See your notifications

**Notifications** (the bell) in the top bar tells you when someone did something that concerns you, in any module. The red number beside it counts the ones you have not read (*99+* above 99); it updates by itself every minute, and when you come back to CORE's tab.

1. Choose **Notifications**. The panel lists your latest notifications, newest first, under **Today**, **Yesterday** and **Earlier**. Each shows who did it (their picture or initials, or the module's icon), what happened, a line of detail, the module and when (*5 min ago*, *Yesterday*). Unread ones are in bold with a dot.
2. Choose one to open what it is about: the request, payslip, ticket, task or record. Opening it marks it read.
3. To mark one read without opening it, choose its tick (**Mark as read**). **Mark all read** clears them all; **Unread only** hides the ones you have read.
4. **See all** opens the **Notifications** page: every notification of the last 60 days, with a **Module** filter, **Unread only** and **Show more**.

With the keyboard: the first notification is selected when the panel opens, the up and down arrows move between them, Enter opens one and Escape closes the panel. On a phone the panel fills the width of the screen; **×** closes it.

What you are told about:

| Module | You hear when… |
|---|---|
| Human Resource Management | a request needs your approval (as a supervisor, a named approver or HR); a request that waited for you was withdrawn or cancelled; your own request was approved, rejected, returned for revision or cancelled by someone else; your payslip is ready |
| IT Assets | equipment is assigned to you, or supplies are issued to you |
| Service Desk | a ticket is assigned to you, or its requester replies (agents); an agent replies to your ticket, or resolves or closes it |
| Sales & CRM | someone makes you the owner of a lead, deal, account, contact, bid or contract |
| Projects | the same as **For you** on **My work**: a task assigned to you, a mention, a comment, a task done or cancelled, being added to a project |
| System | an administrator answers your feedback |

You are never told about your own actions. A notification says only what the page it opens would show you: an approver sees who asked for which days, not the reason. Notifications from a module your company has turned off are hidden. Project notifications are the same ones as **For you** on **My work**: reading one in either place reads it in both, and the number next to **My work** follows.

### Chat with someone

**Chat** (a speech bubble, beside **Notifications** in the top bar) is for quick messages to anyone at the company, your project team, a group, or an office such as HR, the Payroll office or the IT Service Desk. Its red number counts the messages you have not read.

1. Choose **Chat**. The panel lists your latest conversations; choose one, or **New**.
2. **Open chat** opens the **Chat page** in a tab of its own, with all your conversations. Write, and press **Enter** to send.

![The chat button and its panel](chat-button.jpg)

Everything about it (files, reactions, groups, project chats, offices, muting and reporting) is in [the chat guide](chat). Event staff accounts have no chat.

### See your project tasks (My work)

If you are on a project, **Project Management** is one of your modules, whatever your account type.

1. Open **Project Management**. **Overview** lists the projects you are on.
2. Open **My work** in the side menu. **For you**, at the top, tells you what others did that concerns you: a task assigned to you, an @mention, a comment on your task, your task moved to done or cancelled, being added to a project. New ones are in bold; several on the same task are one line (*3 comments on …*). Open one, or click its tick, to mark it read; **Mark all read** clears them all.
3. Below are the tasks assigned to you in every project: **Overdue**, **Today**, **This week**, **Later** and **No date**. The number next to **My work** counts the overdue ones, today's and the unread **For you** ones.
4. Change a task's status in its row, or click it to open it.

If you are on a project that tracks time (most do not: they use task sizes, not hours), **Timesheet** in the same menu is where you enter your hours for the week, separately from clocking in. See [the projects guide](projects#fill-in-your-timesheet).

### Get the daily digest by email

**My work** also has your **Daily digest**: your overdue tasks, those due within 3 working days, milestones at risk in projects you manage, and how many **For you** you have not read. When your company has turned on digest emails and your employee record has an email address, CORE emails it to you once a working day (07:30 unless your company chose another time), only when there is something in it.

1. Open **Project Management → My work**.
2. Under **Daily digest**, tick or untick **Email me a daily digest**. The line under it says whether, when and where it is emailed, or why not.

**Show today's digest** opens the same lists on the page. See [the projects guide](projects#get-the-daily-digest).

Your **My Home** page in Human Resource Management also shows **My project tasks** when you have some. See [the projects guide](projects).

### Add your profile picture

1. Choose your name at the top right, then **Add my picture** (**Change my picture** once you have one).
2. Choose **Choose a photo or GIF…** and pick a photo; on a phone you can also take one.
3. Move **Zoom**, **Left – right** and **Up – down** until your face sits in the circle.
4. Choose **Save picture**.

An animated GIF works too, so your picture can move: pick one of up to 1 MB (and at most 1024 × 1024 pixels). CORE keeps it as it is, so there is no zoom or framing: the circle shows its middle.

![Choosing a profile picture](getting-started-picture.jpg)

Your picture is shown instead of your initials next to your name: at the top right, in project members, task cards, comments and watchers, record owners in Sales & CRM, and Users & Access. Everyone signed in to CORE can see it, so choose one you are happy for colleagues to see. CORE keeps only a small square of the photo (256 × 256). People who have asked their device for less motion (*Reduce motion* in its settings) see the first frame of a GIF, standing still. **Remove my picture** in the same window brings your initials back. Your **My profile** page (in the same menu) has **Add my picture** too.

### See your profile, and a colleague's

1. Choose your name at the top right, then **My profile**.
2. At the top: your picture, your name and your **role in the company**, such as *Software Engineer*, with your department. Everyone signed in to CORE sees this part.
3. **Account**: your username, your account type, whether 2-step sign-in is on, and since when you are in CORE; with **My security** and **Change password**.
4. **Employment** (if your account is linked to an employee record): employee number, position, department, status, date hired and supervisor. Your personal details, government IDs and bank are on **My HR record** in Human Resource Management.
5. **What you can open**: each module, what you do in it (for example *Own equipment* or *Agent*) and **Open**; the ones you cannot open show *No access*.

![Your profile](getting-started-profile.jpg)

Click a person's name in a project's **Members**, a task's **Watchers** or a comment to see their profile: their picture, name, role in the company, department and supervisor, and the projects you are both on. Their account and what they can open are not shown to you; only administrators see them.

Your role in the company is set by an administrator; until then it says *Employee*. It is what your colleagues see beside your name, and it does not change what you can open: that is your account type. To change it, ask an administrator.

### Change your password

1. Choose your name at the top right, then **Change password**.
2. Type your **Current password**, then the **New password** (at least 8 characters) and type it again under **Confirm new password**.
3. Choose **Change password**.

You stay signed in on this browser and are signed out everywhere else. The new password must be at least 8 characters and cannot be a common password or contain your username or name: three unrelated words make a strong one.

### Turn on 2-step verification

With 2-step verification, signing in needs your password and a code from an app on your phone, so a stolen password alone is not enough. You need an authenticator app, for example Google Authenticator, Microsoft Authenticator or 1Password.

1. Choose your name at the top right, then **My security**.
2. Under **2-step verification**, choose **Set up 2-step verification**, type **Your password** and choose **Continue**.
3. In the authenticator app, add an account and scan the QR code. If you cannot scan it, choose to enter a setup key in the app and type the key shown under the code.
4. Type the 6-digit code the app shows under **Code from the app** and choose **Turn on**.
5. CORE shows ten **recovery codes**. Choose **Copy** or **Download** and keep them somewhere safe, away from your phone. Each one signs you in once if you lose your phone. They are shown only now.
6. Tick **I have saved my recovery codes** and choose **Done**.

You are signed out on every other device; sign in there again with a code.

![My security](getting-started-security.jpg)

> **Tip:** When few recovery codes are left, choose **New recovery codes** under **My security**. The old ones stop working. **Turn off** asks for your password and a code; it is not offered when your company requires 2-step verification.

### See where you are signed in

1. Choose your name at the top right, then **My security**.
2. **Where you are signed in** lists each browser with its network address, when it signed in and when it was last used. *This device* is the one you are using.
3. Choose **Sign out** on a row to end that session, or **Sign out everywhere else** to end all the others.

If you see a device you do not recognize, sign it out and change your password.

### Switch between light and dark

Choose your name at the top right, then **Dark mode**; to go back, choose **Light mode** in the same menu. CORE remembers the choice on this browser. The Help pages follow it too.

### Use CORE on a phone

CORE works in the phone's browser; there is nothing to install. On a narrow screen the side menu folds away: choose the **menu** button (three lines) at the top left to open it, and tap outside it to close it. Tables become cards, one per row. On a tablet or a phone turned sideways the wide lists are cards too, with the fields side by side and each label above its value, and the row's buttons at the top right.

- **Filters**: on a phone or a tablet a list's filters (owner, status, stage…) fold into one **Filters** button next to the search. The number on it says how many are on; tap it to see and change them (it stays shaded while they are open). A search hint too long for the box is shortened, such as *Search…*.
- **Tapping**: a link's tap area grows only into the free space around it, so a tap always opens what is under your finger. In lists such as **My work** the whole row opens the task; the project link in it opens the project.
- **Tabs and chips** that do not fit scroll sideways: a fade at the edge shows there is more, and the tab you are on is always in view.
- **Forms**: when something is missing, every field to fix is outlined with a message under it, and CORE takes you to the first one. When only one field is wrong, its message is under it. On long forms (an employee, an asset, Payroll Setup) the **Save** button (and **Cancel**) stays at the bottom of a phone's or tablet's screen.
- **Messages** such as *Saved.* appear at the top of a phone's or tablet's screen, so they never cover a button. On a computer they rise above a bar at the bottom of the page.
- **The CORE home** starts with today's line stacked: the greeting, your attendance with its button across the screen, then the links to what is due. **Your modules** shows compact tiles, all on one screen; choose **Cards** for the larger cards with more figures.
- **The top bar** keeps the menu, the CORE mark, and **Modules**, **Chat** and **Notifications** as icons, then your picture; **Help & guides** and **Dark mode** are in the menu under your name. The notifications panel fills the width of the screen.
- Turned sideways, the top bar is shorter and windows use the whole height, with their title at the top and their buttons at the bottom.

![CORE on a phone](getting-started-phone.jpg)

> **Tip:** Clocking in from a phone records where you were, if you allow location. See [the employee guide](employee).

### Open the Admin panel (administrators)

Administrators, and anyone your company gave an administration permission (for example the audit log), have an **Administration** section on the CORE home. It starts with the **Admin panel** card; under it are shortcuts such as **Users & Access**, **Settings center**, **Dev log** and **Feedback inbox**.

1. On the CORE home, choose the **Admin panel** card. Or, inside any module, choose **Admin panel** at the bottom of the side menu, or in the **modules** menu.
2. The Admin panel has its own side menu: the **Dashboard**, people and roles, the modules and settings, the records (audit log, dev log, feedback) and the data (backups, demo data). You see only the pages your account may open.
3. To go back, choose **CORE home** at the bottom of its side menu, or the CORE logo.

![The Administration section of the CORE home, with the Admin panel card](getting-started-admin-panel.jpg)

Everything in the Admin panel is described in [the administrator's guide](admin).

### Get help

1. Choose **Help** (the question mark) in the top bar; on a phone, choose your name at the top right, then **Help & guides**. The **Help & guides** page opens in a new tab, on the guide for your job in the module you were in.
2. On the left are **Help home**, this guide, **What's new**, then **Your guides** and the guides for every module.
3. To find something, type a few words in the search box at the top (or press `/`), for example *file a leave*, and press Enter. The results show the guide and section with the words highlighted.

![Help & guides](getting-started-help.jpg)

Each guide has the same parts: **Before you start**, a **Walkthrough** with the demo data, **How to…** steps for each task, **Screens at a glance** and **Questions**. Choose **Print** on a guide for a paper copy.

### Send feedback

1. Choose your name at the top right, then **Send feedback**. It is also at the bottom of every side menu.
2. Choose what kind of feedback it is, the **Module** it is about, and a short **Subject**, then say what happened or what you would like under **Details**. It is the same editor as project comments: bold, numbered steps, a link or a small table from its bar, or type **/**.
3. Choose **Submit feedback**. The administrators read it in their **Feedback inbox** and can reply; you see their answer on the same page.

Use it for a bug, a wrong figure, a missing feature or a confusing screen.

### Sign out

Choose your name at the top right, then **Sign out**. You are also signed out after a while without using CORE (8 hours unless your administrator changed it), after the longest session your administrator allows (24 hours unless changed), or when CORE is restarted.

### Get a form

The company's downloadable forms are kept in one place, **Document circulation**, and each module shows its own on **Forms & downloads** in its side menu (for example a leave application in Human Resource Management, an equipment request in IT Asset Management). The company-wide forms (a clearance, a company ID request) are under **Forms & downloads** on the **CORE home**, after your modules. In **Compact** (how the home starts) each form is a small tile, up to 8 of them: choose one to download it. In **Cards**, up to 4 show as lists; with more, they show as compact cards in a sliding row, like **Your modules** (swipe, or use the arrows or dots). **All** opens them as one list you can search, on a page of the CORE home (**CORE home** at its top takes you back). You always get the latest version, and only the forms for your account type in the modules you open. If the forms cannot be loaded (a lost connection), the section says *Couldn't load the company's forms* with **Try again** and a link to **Forms & downloads**.

![Company-wide forms on the CORE home, as small tiles](forms-home.jpg)

![Forms & downloads in Human Resource Management](forms-downloads.jpg)

## Screens at a glance

| Screen | What it is for |
|---|---|
| Sign-in page | The dark CORE bar and one card: your username and password; the 2-step code or a recovery code; choosing your own password the first time; **Can't sign in?** under the card |
| CORE home | Today's line: the greeting and date, your attendance with **Clock in** or **Clock out**, and links to what is due (**Approvals**, **Project tasks**, **Sales tasks**, **Tickets for you**, **Ticket reply**); your modules all at once as tiles (**Compact**, how CORE starts), or in a sliding row of larger **Cards** (the ones you pinned first, then the others you may open, with live figures, then the ones coming soon); for administrators, the **Admin panel** card and shortcuts |
| Admin panel | For administrators: users, roles, modules, settings, records and backups (see [the administrator's guide](admin)) |
| Modules menu (**Modules** in the top bar) | Switching modules from anywhere |
| **Notifications** (the bell) | What others did that concerns you, from every module; the number of unread ones; open one to go to it |
| Notifications page (**See all**) | All your notifications of the last 60 days, by module, unread only, with **Show more** |
| **Chat** (the speech bubble) | Your latest conversations and the unread count; **Open chat** opens the Chat page (see [the chat guide](chat)) |
| **Help** (question mark; on a phone, **Help & guides** under your name) | The guide for your job, search, and what's new |
| Your name (top right) | My profile, Add or change your picture, Dark mode, Send feedback, My security, Change password, Sign out; on a phone, Help & guides |
| My profile | Your role in the company, account, employment and the modules you can open; a colleague's public profile |
| My security | Change password, 2-step verification and recovery codes, where you are signed in |
| Send feedback | A message to the administrators about CORE |

The screens of each module are described in its guide: [the employee guide](employee), [approving requests](approver), [HR](hr), [payroll](payroll), [IT assets](it-assets), [the service desk](service-desk), [sales](sales), [projects](projects) and [administration](admin).

## Questions

**I forgot my password. What do I do?**
Ask an administrator, as **Can't sign in?** under the sign-in card says. They set a temporary password in **Admin panel → Users & Access**, and CORE asks you to choose your own when you sign in. If your company has the IT Service Desk's public form on, the same line links to it (**contact the IT Service Desk**), so you can ask without signing in.

**Single sign-on says CORE couldn't sign me in. What do I do?**
Ask an administrator, and sign in with your username and password meanwhile. CORE matches your company account to your CORE account only by the account's **Sign-in email**, which an administrator sets (the work email on your employee record is not enough), and only when your email is verified in the company account. Use the same company account each time: once linked, your CORE account stays with it.

**I lost my phone and my recovery codes. How do I sign in?**
Ask an administrator to reset your 2-step verification in **Admin panel → Users & Access**. You then sign in with your password and, if your company requires it, set it up again on your new phone.

**CORE says the code is not right, but I typed what the app shows.**
The codes depend on the time. Check that the time on your phone is set automatically, and type the code before it changes. Each code works once.

**A page says *This page didn't load*. What do I do?**
Choose **Try again**. If it says *Couldn't reach CORE*, check that your device is online first. **CORE home** takes you back to the start. If it keeps happening on one page, tell your administrator which page you were opening.

**A module is locked on the CORE home. Why?**
Your account type does not include it. If your work needs it, ask an administrator. They can change your account type, change what your account type may do, or, for the service desk, the CRM and Projects, give you access to that module only. A module your company turned off is not shown. Project Management also opens for anyone a project manager adds to a project.

**Why don't I see My Home or My Payslips?**
Your sign-in account is not linked to your employee record. An administrator links it in **Admin panel → Users & Access**.

**Is my data private?**
Each account sees only what its job needs. Pay, government ID numbers and bank details are shown only to HR, payroll and administrators, and the numbers are masked until someone chooses to show them. Who viewed or changed personal data is recorded in an audit log, as the Data Privacy Act (RA 10173) expects.

**Does CORE email me my notifications, or show them on my phone's lock screen?**
No. Notifications are in CORE only: the bell's number updates while CORE is open, with no sound and no pop-ups. Project Management's daily digest is the only email (see [Get the daily digest by email](#get-the-daily-digest-by-email)). Notifications older than 60 days are removed, and CORE keeps your latest 200.

**I opened a notification but the page says I cannot open it.**
What it is about may have changed since: the request was deleted, you were taken off the project, or your account type changed. The notification stays in your list; mark it read.

**Which browsers work?**
Any current Chrome, Edge, Firefox or Safari, on a computer or a phone.

**Why does CORE open faster after the first time?**
Your browser keeps CORE's screens, styles and fonts until CORE is next updated, so only your data is fetched. Each module's screens are fetched the first time you open that module, not all at the start. You never need to clear your browser's cache: an update gives the new screens new addresses.

**CORE reloaded by itself when I opened a page.**
CORE was updated while you had it open. The first time you open a screen after that, CORE reloads once with the new version and opens what you chose. Only the page you were leaving reloads; what you had saved is kept.

**Where are the dates and times from?**
From CORE's server, in Philippine time, not from your computer's clock.

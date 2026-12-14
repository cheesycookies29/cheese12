---
id: service-desk
title: Working the IT Service Desk
summary: For helpdesk agents and IT: the ticket queue, replies and internal notes, assignment, status and service levels, logging calls, tickets by email and from the public form, and the service desk settings.
roles: support, it
apps: helpdesk
order: 45
---

## Before you start

This guide is for **helpdesk agents** and **IT asset managers**: the people who answer IT Service Desk tickets. Administrators set up the desk's email and rules (see [Service desk settings](#service-desk-settings-administrators-only)). Equipment, stock and problem reports are covered in [the IT assets guide](it-assets).

- Sign in and open the **IT Service Desk** tile on the home page. You land on the **Overview**.
- **Agents** see every ticket, reply, add internal notes and can be assigned tickets. Administrators, IT Asset Managers and Helpdesk Agents are agents by default. An administrator can turn agent access on or off for any account.
- Everyone else, and you for your own problems, uses **My tickets**.
- Tickets come from four places: **My tickets** in CORE, **email** to the helpdesk address, the **public form** at `/support`, and agents who **Log a ticket** for a call or a walk-in. The channel shows under the ticket number: *Portal*, *Email*, *Web form* or *Agent*.
- To try things out, load the demo data and sign in as `it.demo` (password `demo1234`). The demo has four tickets.

## Walkthrough

A first tour with the demo data. It takes about ten minutes.

### The overview

1. Sign in as `it.demo` and open **IT Service Desk**. The bar across the top counts **Open**, **Overdue**, **Awaiting reply**, **Unassigned** and **Assigned to me**. The line under each number says what it means now: how many open tickets are urgent or high, how late the oldest overdue ticket is, how long a requester has waited longest for a reply, how long the oldest ticket has had no agent, and whether any of yours are overdue. An overdue count shows in red. Click a count to open that list.
2. **Needs attention** (on the left) lists tickets that are overdue or waiting on the desk: each row shows the priority, the ticket, who asked (and whether they replied, and who has it), and what the desk owes next, such as *Reply 7 days late* in red or *Reply in 2 h*. **Assigned to me** (on the right) lists your own open tickets. Each shows its first 8, and the number beside its heading counts them all; **Open list** (where tickets waiting on the desk have a dot and a bold subject) and **My list** open the full lists.
3. On the CORE home, **Tickets for you** in the line at the top counts the tickets assigned to you that wait on your reply, and opens your list (**Mine**). The **IT Service Desk** tile shows the overdue tickets first, then those awaiting a reply.
4. Service desk managers also see a line under the title about email: *Email intake is off…* with **Set up email**, or the address the desk receives at and when it was last checked (in red if the last check failed).

![The IT Service Desk overview](desk-overview.jpg)

### The queue

1. Open **Tickets**. It shows open tickets: overdue first, then by priority, then the most recently updated.
2. A dot and a bold subject mark a ticket waiting on the desk: the requester wrote last. **Status** and **Priority** are words; priority has a small square, red for *Urgent* and amber for *High*. The **Due** column says what the desk owes next and when: *Reply in 2 h*, in amber when it is close, or *Reply 2 days late* in red. Once the first reply is sent it counts down to the fix (*Resolve in 3 days*). A ticket waiting on the requester, resolved or closed shows a dash.
3. Use the tabs **Open**, **Mine**, **Unassigned**, **Overdue**, **Resolved & closed** and **All**, and the filters for priority, category and assignee. The search box looks in the number, subject, requester and message text.

![The ticket queue](desk-queue.jpg)

### A ticket with a reply and an internal note

1. Click the row *HD-000002 Request: second monitor for sales desk*.
2. The line under the title says the ticket's status, priority, what is due next (if anything), and who asked and when.
3. The conversation reads from the top, like an email thread: each message shows the writer's picture or initials, their name, *Requester* or *IT Service Desk*, and the time. The **Internal note** sits on a warm tint and says *Internal note, agents only*. Mark never sees internal notes.
4. On the right, **Ticket** holds the status, priority, category, assignee and related asset. **Service level** shows when the first response was made (*Met* in green or *Late* in red) and when the ticket is due to be resolved.

![A ticket: the conversation, the reply box and the ticket details](desk-ticket.jpg)

### Answer a new ticket

1. Go back to **Tickets** and open *HD-000004 Cannot open the Projects shared drive*. It is *New* and *High*.
2. Under **Assignee**, choose yourself. The ticket becomes *Open*.
3. Type a reply, leave **Then** at *Waiting on requester* and click **Send reply**. The first response is now recorded.

## How to…

### Reply to the requester

1. Open the ticket. Leave **Reply to requester** selected. On a phone or tablet the conversation and the reply box come first; the ticket's status, priority, assignee and the other details are after them.
2. Type your reply. To use a standard answer, pick it under **Insert saved reply…**; the requester's first name and the ticket number are filled in.
3. To add screenshots or PDFs, click **Attach** (up to 5 files).
4. Under **Then**, choose the next status. For a *New* or *Open* ticket it suggests *Waiting on requester*. Choose *Resolved* if your reply fixes it.
5. Click **Send reply**.

The reply shows in the requester's **My tickets**, and a requester with a CORE account is told by the **bell** in the top bar (internal notes never). If outgoing email is set up and the requester has an email address, it is also emailed, and the conversation shows *Emailed to …*. Otherwise it shows *Not emailed* with the reason. If the ticket was unassigned, it is assigned to you.

### Add an internal note

1. Open the ticket and choose **Internal note**.
2. Type the note, for example what you tried or which spare to use, and click **Add note**.

Notes are for agents only. The requester never sees them, in CORE or by email.

### Assign a ticket, change status, priority or category

1. Open the ticket.
2. In **Ticket** on the right, change **Status**, **Priority**, **Category** or **Assignee**. Each change is saved at once and noted in the conversation. Status changes are shown to the requester too; the other changes are for agents only.
3. To link the ticket to a piece of equipment, pick it under **Related asset**. **Open asset** then takes you to it.

When you assign a ticket to another agent, the **bell** in the top bar tells them; after that, it tells the assignee each time the requester replies (the queue is not told: an unassigned ticket shows in **Tickets**). A requester with a CORE account is told when the ticket is resolved or closed.

The statuses are *New*, *Open*, *Waiting on requester*, *On hold*, *Resolved* and *Closed*. Changing the priority changes the due times. If another agent has the same ticket open, a notice says so at the top.

### Keep to the service levels

Each priority has a target for the first response and for the resolution, in hours. The defaults are:

| Priority | First response | Resolution |
|---|---|---|
| Urgent | 1 | 8 |
| High | 4 | 24 |
| Normal | 8 | 72 |
| Low | 24 | 120 |

1. The **Due** column in **Tickets** (and the line under a ticket's title) shows *Reply in …* until the first reply, then *Resolve in …*. It turns amber when the time is nearly up, and red when it is overdue, saying how late: *Reply 2 days late*.
2. Open **Tickets → Overdue** to see every ticket past its target.

While a ticket is *Waiting on requester*, *Resolved* or *Closed*, it shows no due time and does not count as overdue.

### Log a ticket on someone's behalf

Use this for a request by phone, chat or in person.

1. Open **Log a ticket**.
2. Enter the **Requester name** and **Requester email (for replies)**. If the email belongs to someone with a CORE account, the ticket also shows in their **My tickets**. Administrators can pick the person under **Requester** instead.
3. Enter the **Subject**, **Category** and **Priority**. **Assign to** starts with you. Pick a **Related asset** if it is about one.
4. Write the **Description**, add attachments if you have them, and click **Create ticket**.

The ticket opens on the *Agent* channel with the line *Logged by … on behalf of …*.

![Log a ticket for a phone call or walk-in](desk-log-ticket.jpg)

### Tickets by email

When an administrator has set up the helpdesk address, CORE checks the mailbox every few minutes.

- A new email becomes a ticket on the *Email* channel, with the category and priority set for emailed tickets. The sender gets an acknowledgement with the ticket number, if that is turned on and outgoing email is set up.
- A reply to the desk's email, or an email with the ticket number (for example `[HD-000123]`) in the subject, is added to that ticket. A reply to a ticket that is *Waiting on requester* or *Resolved* reopens it.
- An email about a *Closed* ticket starts a new ticket that mentions the old number.
- Out-of-office replies, bounces, mailing lists and the desk's own mail are ignored. PDF and image attachments are kept.

### Tickets from the public form

The public form at `https://<your CORE address>/support` lets anyone, with or without an account, send a complaint or request. An administrator turns it on. While it is on, the sign-in page links to it too: **Can't sign in? … or contact the IT Service Desk**, under the sign-in card, so people locked out of CORE can ask for help.

![The public form at /support](desk-public-form.jpg)

1. Each request becomes a ticket on the *Web form* channel. The sender gets a reference number and a private tracking link.
2. On the ticket, **Service level** shows **Requester's tracking link**. Click **Copy link** if the person lost it. Share it only with them.
3. Reply as usual. The sender reads your reply on the tracking link, and by email if outgoing email is set up. They can reply there too.

Requesters from outside the company are marked *Outside the company*.

### Send a sales enquiry to Sales & CRM

Some tickets, often from the public form, are really sales enquiries.

1. Open the ticket and click **Send to Sales & CRM**.
2. CORE creates a lead with the requester's details and the message, and opens it. The ticket notes *Sent to Sales & CRM as lead …*.

The button shows only for accounts with Sales & CRM access. If yours does not have it, add an internal note and pass the ticket to an administrator or the sales team.

### Add a ticket to a project

A ticket that is really project work (a change request on a system you are rolling out, a site visit for a project) becomes a task in that project. You need to be a member of the project.

1. Open the ticket and click **Add to a project**.
2. Pick the **Project** and click **Add task**.

The task gets the ticket's subject, priority and first message, and a link to the ticket. The ticket shows the task under **Project tasks**, and an internal line *Added to project PRJ-… as task PRJ-…-…*. The task shows the ticket's status as it changes. Closing one does not close the other. See [the projects guide](projects).

![Adding a ticket to a project](desk-add-to-project.jpg)

### My tickets: your own requests

**My tickets** is in the menu for everyone. Use it for your own IT problems.

1. Click **+ New ticket**. Fill in the **Subject**, **Category**, **How urgent?**, the equipment it is about (optional) and **Describe the problem**. Click **Submit ticket**.
2. Click a ticket to read replies and **Add a reply**. Click **My problem is solved** when it is fixed.

![A ticket in My tickets, as the requester sees it](desk-my-tickets.jpg)

A reply to a resolved ticket reopens it. A closed ticket cannot be reopened: open a new one and mention its number. See [the employee guide](employee) for more.

### Service desk settings (administrators only)

**Service desk settings** is in the menu for **administrators only**. Agents ask an administrator for these changes. It has five tabs:

1. **Receiving email**: the **Helpdesk email address**, the mailbox it is read from (pick the **Email provider** to fill in Gmail, Microsoft 365 or Zoho), the sign-in and app password, **Check every (minutes)**, **Who can open tickets by email**, and the category and priority for emailed tickets. Tick **Receive email at this address** and click **Save**. **Test connection** checks the sign-in; **Check mail now** imports at once.
2. **Sending email**: the outgoing mail (SMTP) server, usually with **Use the same sign-in as the mailbox**. Tick **Send replies by email** and click **Save**. The server must be allowed to send for the helpdesk address's domain, or replies land in spam (with Google Workspace, use Google's server; Amazon SES only for a domain verified there). The second switch, **Use for Corp Comm YEP tool event emails**, is for event invitations and is set separately (see [Set up email with Amazon SES](admin#set-up-email-with-amazon-ses)). **Send a test email** checks it. Project Management's **daily digest** goes out through the same server, from the helpdesk address (see [the projects guide](projects#set-up-the-daily-digest-project-managers)).
3. **Tickets & replies**: the **Categories (one per line)**, the **Service level targets (hours)**, **Close resolved tickets after (days)**, the acknowledgement email, and **Saved replies** (**+ Add**).
4. **Public form**: **Accept requests from this link**, the page title and introduction, the categories visitors can choose, and the link to share.
5. **Agents**: who works tickets. Turn **Agent access** on or off for any account.

![Service desk settings: receiving email](desk-settings-email.jpg)

![Service desk settings: categories, service levels and saved replies](desk-settings-tickets.jpg)

Only administrators can delete a ticket (**Delete**, on the ticket).

### Get a form (Forms & downloads)

**Forms & downloads** in the side menu lists the forms IT Service Desk gives you, by category, always the latest version: click **Download**, fill it in, and hand it in where its description says. Only published forms for your account type show here.

### Keep IT Service Desk's forms (Document circulation)

IT Asset Managers keep the forms IT Service Desk gives its people to download (an access request form to attach to a ticket). Open **Document circulation** in the side menu:

1. Click **Upload a form**, choose the file (PDF, Word, Excel, PowerPoint, OpenDocument, a picture or a ZIP), and give it a title, a category and, if your company numbers its forms, its **form code / revision** (for example *HR-F-012 Rev. 3*).
2. Choose **who may see and download it**: everyone who opens the module, or only some account types.
3. **Keep as a draft** to check it first, or **Publish now**. A published form shows at once on **Forms & downloads**.
4. When the form changes, click **New version** on its row and upload the new file with a short note (*Signatories updated*). People always get the latest; the earlier versions stay under **Versions** (choose one to download it), with who uploaded each and when. **More → Restore a version** makes an earlier one current again, as a new version.
5. **More → Retire** hides a form people should no longer use; it is kept with its versions and **Bring back** publishes it again. Only a draft that was never published can be deleted.

Every upload, change and download of an earlier version is in the audit log.

## Screens at a glance

| Screen | What it is for |
|---|---|
| Overview | Counts of tickets awaiting a reply, unassigned, yours, overdue and open; what needs attention |
| Tickets | The queue with views, filters and search; open a ticket to reply, add notes, assign and change status |
| Log a ticket | A ticket for a call, chat or walk-in, on someone's behalf |
| Service desk settings | Administrators only: receiving and sending email, categories, service levels, saved replies, the public form and agents |
| My tickets | Your own requests to the IT Service Desk |

## Questions

**What does "Waiting on requester" do?**
It tells everyone the desk is waiting for an answer from the requester. The ticket shows no due time and is not counted as overdue. When the requester replies, it goes back to *Open*.

**Does a resolved ticket stay open for the requester?**
Yes, for 7 days by default. Until then a reply from the requester reopens it. After that it closes by itself. Administrators change the number of days under **Tickets & replies**.

**Why was my reply not emailed?**
Outgoing email is not set up, or the requester has no email address. The reply is still in their **My tickets** or on their tracking link. The reason shows under your reply.

**Can the requester see internal notes or files attached to them?**
No. Notes and their files are shown to agents only.

**The Insert saved reply list is missing. Why?**
There are no saved replies yet. An administrator adds them under **Service desk settings → Tickets & replies**.

**Is the public form protected against spam?**
Yes: a hidden trap field, a minimum time to fill in the form, and at most 5 requests per visitor per hour and 10 per email address per day. The form tells visitors that their details are used only to answer their request, in line with the Data Privacy Act of 2012.

**What is the difference between a ticket and a problem report?**
A problem report is filed by an employee from **My Assets** about equipment assigned to them, and is handled under **IT Asset Management → Problem reports**. A ticket is any request to the service desk. See [the IT assets guide](it-assets).

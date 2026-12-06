---
id: whats-new
title: What's new in ATLAS
summary: The changes in each update, newest first, and which guide explains them.
roles: student, teacher, guardian, registrar, dean, admin, hr, payroll, accountant, budget, cashier, supply, approver, staff
apps: home
order: 2
---

## December 2026

### The menu under your name opens on hover
- On a computer with a mouse, the menu under your name (on the ATLAS home page and in every system) now opens when you rest the pointer on your name and closes when you move away. Click your name to keep it open; **Esc** closes it. On phones and tablets, tap as before. Drop-down menus now fade in and out gently. See [Getting started](getting-started).

## November 2026

### ATLAS Documents: files and sharing for everyone
- A new system, **Documents**, on the ATLAS home page for every employee and student (not for parents). Keep your own files in **My files**, work in the folders your office or college shares (**School folders**), and open what others share with you (**Shared with me**). See [the Documents guide](documents).
- Files go up in pieces with a progress bar, keep every version, can be checked out while you edit them, and are found by their words (text, Word, Excel, PowerPoint and OpenDocument files). ATLAS reads each file to tell what it really is: programs, scripts, web pages, SVG and Office files with macros are never accepted, and a file whose name does not match its content is refused. Every file is encrypted on the server.
- Share a document or folder with people, account types, departments or everyone signed in, at **Can view**, **Can edit** or **Can manage**; never more than you have. Employees can send links to people outside the school, with a password, an end date and a download limit, and collect files with an upload link. Students share with their teachers and classmates by name only.
- Administrators set the rules in **Admin panel → Document control**: file types, size and storage, sharing and links, the trash, and the activity (links that work, refused uploads, an integrity check of every file). See [the administrator's guide](admin#set-the-rules-for-documents). Keep the new server key (`server.key` beside the data file) with your backups: see [Questions](admin#questions).

### Second security review: first fixes
- **Quizzes:** with *Students see answers: Right after they submit*, a student who still has attempts left now sees their score only. The correct answers show once no attempts are left or the quiz closes, so a second attempt is still the student's own work. See [the teacher's guide](teacher#build-a-quiz-or-exam) and [the student's guide](student#take-a-quiz-or-exam).
- **Parents:** a link that does not share **Grades** no longer shows final grades under **Enrollment**.
- **Keycloak:** matching by username links teachers, registrars, deans, administrators and officers only when their verified Keycloak email is also the one on their ATLAS account. With ATLAS passwords switched off, typing a password gives the same answer whether it was right or not. See [the administrator's guide](admin#set-up-single-sign-on-with-keycloak).
- The **Apply for admission** form accepts ten applications an hour from one network address.
- **People, payroll:** a finalized payroll run is the record of what was paid, so only an administrator can delete it; the payroll office corrects it in the next run with **Adjust**. See [the payroll guide](payroll#questions).
- **People, privacy:** the reason for a leave and its medical certificate are shown to HR only. The payroll office sees the type, dates and status.
- **People, own records:** officers cannot add or change their own attendance, loans or which leave they get, and HR cannot unlink a Finance office account. A leave day entered in the DTR always has a leave type.
- When ATLAS refuses something (for example deleting a payroll run that Finance is using), the screen now says why instead of doing nothing.
- **Finance, payments:** a voucher is paid to the bank account it was certified with. An LDDAP-ADA voucher is certified only when the payee's card has a bank account, and a later change to the card does not change where an approved voucher is paid. See [the cashier's guide](cashier#pay-by-lddap-ada).
- **Finance, card file:** on an existing card, the name, bank details, status (including blacklisting) and fidelity bond are changed by the Chief Accountant or an administrator only, and **History** keeps the old and new value.
- **Finance, supplies:** nobody approves or issues their own requisition.
- **For whoever looks after the server:** new servers run Node.js 22 and require IMDSv2, and an update's tests no longer run as root. A server set up earlier needs one command, once: see `deploy/aws/EC2.md`, *Bringing an older server up to date*.
- **Finance, small fixes:** **New advance (DV)** opens the form as a cash advance; depreciation offers **Book** only for a month that has ended; a voucher shows what an advance is for in words.

### The guides were checked against every screen
- Every guide was followed step by step in ATLAS and corrected where a name, a step or a result no longer matched the screen: confirmations that were missing (**Finalize**, **Withdraw**, **Release**), buttons that load a report (**Show**), where a list is filtered, and who may do what.
- The guides now use the same words throughout: **choose** a button, link or tab; **press** a key; **tick** a box.
- [Getting started](getting-started#questions) explains the newer messages: *Too many requests*, the lock after wrong passwords, and being taken back to the sign-in page.

### Small fixes found while checking the guides
- In Finance and Academic, choosing a row of a list opens the record every time (it could stop working after the first list you opened).
- When your session ends, the sign-in page now says so. When you send too many requests, ATLAS shows *Please wait a moment* with the time to wait, instead of *Cannot reach the server*.
- A dean's account can be linked to their employee record, so deans get self-service in People. See [the HR guide](hr#give-an-employee-a-sign-in-account).
- The calendar no longer shows classes and due dates from an enrollment request that is still waiting for approval.

### Help & guides: better search, and help before you sign in
- The search on the **Help & guides** page now looks in each section and each question, and understands everyday words: *login* finds **Sign in**, *salary* finds your payslips, *tuition* finds your receipts. Your own guides come first, and each result opens at the right section.
- **Help & guides** on the sign-in page now opens [Getting started](getting-started) without signing in: how to sign in, what to do about a forgotten password or a locked account, and what each sign-in message means. The other guides open once you are signed in.

### Security review
- ATLAS now limits how fast one person or one network address can send requests, and how many wrong passwords one address may try. Administrators set both under **Settings & branding → Sign-in and passwords**. See [the administrator's guide](admin#change-school-settings-and-branding).
- A wrong-password lock now applies to the address the wrong passwords came from, so nobody can lock a colleague out from elsewhere.
- Password hashes are now also encrypted with a key kept outside the data, so a copied backup cannot be used to guess passwords. **Settings & branding → Sign-in and passwords** shows it is on. See [the administrator's guide](admin#make-a-backup-or-restore-one).
- Only administrators create and change Finance office accounts, also in People. Officers cannot change their own leave, pay or payslip. See [the HR guide](hr).

### A new sign-in page
- Every ATLAS sign-in page (the home page, the admin panel, and the page shown when an account cannot use a system) has a new look: the school's seal and name at the top, the form under it, and the systems ATLAS opens at the bottom. **Help & guides** and **Dark mode** are now on the sign-in page too. See [Getting started](getting-started#sign-in).

### A tidier home page
- **Your systems** on the ATLAS home page is now one row of tiles of the same size. When they do not all fit, use the arrows beside *… available*, the dots under the tiles, or swipe. See [Getting started](getting-started#walkthrough).

### REX Bookstore e-Reader (coming soon)
- The ATLAS home page has a **REX Bookstore e-Reader** tile, marked **Coming soon**: e-books for your subjects from the REX Bookstore app's library, for students and teachers. Administrators switch it on under **Home page & systems** once it is connected. See [the administrator's guide](admin#choose-what-the-atlas-home-page-shows).

### School calendar
- Students, teachers and parents have a **Calendar** in Learn: class meetings, due dates (and whether work was handed in), examinations, holidays and days without classes, school events and term dates, by month, week or list, with filters. Parents see each linked student as far as the link allows. Subscribe from Google Calendar, Outlook or a phone. See [the student's guide](student#use-the-calendar), [the teacher's guide](teacher#use-the-calendar) and [the parent's guide](parent#see-the-school-calendar).
- The calendar has a cleaner look: one frame, a dot and time for each class or due date, events of several days as one bar, tick boxes to show or hide each kind, a week of seven columns and a list with the date beside each day.
- Administrators and registrars plan it under **School calendar** in the Admin panel: each event has a kind (holiday, examinations, meeting…), who it is for, and whether classes are held. See [the administrator's guide](admin#plan-the-school-calendar).

### Settings for administrators
- A **Settings center** in the Admin panel lists every setting of every system in one place: search it, see what differs from the defaults, restore a default, and see who changed what, with the value before and after; any change can be undone. Settings can be exported to a file and imported into another ATLAS, with a preview. See [the administrator's guide](admin#find-any-setting-and-compare-it-with-the-default).
- **Roles & permissions**: administrators choose what each account type may do in each system. See [the administrator's guide](admin#change-what-an-account-type-may-do).
- New settings: password length and letters-and-digits, lockout, signing out after idle hours, always changing the first password, the largest upload, the quiz grace period, the parent absence alert, and the format of student, employee and document request numbers. See [the administrator's guide](admin#change-school-settings-and-branding).
- Academic's grading scale can have bands added or removed and a different lowest passing grade, with checks that the scale is in order. See [the registrar's guide](registrar#change-the-academic-settings).
- Payroll setup shows the leave type tardiness is charged to and the payroll fund cluster. See [the payroll guide](payroll#change-payroll-setup).

### Help & guides
- A **Help** button (the question mark in the top bar) in every system opens the guide for your job there. Every guide has a walkthrough, how-to steps, the screens and common questions. See [Getting started](getting-started).
- Administrators can edit any guide, and add the school's own; see [the administrator's guide](admin#edit-a-guide).
- The Help page has a new look: the guides by system on the left, *On this page* on the right, numbered steps, framed screenshots that open larger, and search from the top bar (press `/`). See [Getting started](getting-started#get-help).

### ATLAS People: government payroll
- Payroll follows the national government's rules for a state university: salary grade and step (EO 64, s. 2024), PERA, RATA, GSIS, PhilHealth, Pag-IBIG, BIR tax, loans with the ₱5,000 net-pay floor, and the mid-year bonus, year-end bonus and cash gift, PEI and clothing allowance. See [the payroll guide](payroll).
- A finalized payroll goes to ATLAS Finance from its **Finance** tab: the obligation request, the payroll voucher and the remittances to GSIS, PhilHealth, Pag-IBIG and BIR. See [the payroll guide](payroll) and [the budget officer's guide](budget-officer).
- Clock-in locations and the shared time clock; the HR dashboard shows today's attendance per employee. See [the HR guide](hr).

### ATLAS Finance
- Clearer screens throughout, a **Find a document** page, and the dashboard's **Waiting for you** list for each office. See your office's guide.

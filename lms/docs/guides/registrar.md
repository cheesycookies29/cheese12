---
id: registrar
title: The registrar's office in ATLAS
summary: Run enrollment, applicants and the catalog in the Admin panel, and keep student records, grades, documents, fees and free higher education in ATLAS Academic.
roles: registrar
apps: admin, academic
order: 40
---

## Before you start

This guide is for registrars and their staff. Your work happens in two places:

- **The Admin panel of ATLAS Learn**: enrollment requests and waitlists, applicants, student accounts, and the catalog (sections, courses, terms, programs).
- **ATLAS Academic**: student records, curricula, grade sheets, grade changes, document requests, reports and the academic settings; and the fees: fee schedules, assessments, free higher education, scholarships and orders of payment.

To sign in, open the ATLAS home page and sign in with your username (or email) and password. On the home page, the row of systems under your name has **Academic** and the **Admin panel** (where you run Learn), and **Waiting for you** lists your queues in every system: enrollment requests (late once classes have begun), applicants, grade sheets, document requests and the students to assess. You can also sign in to the Admin panel directly at `/admin`.

If you work at more than one campus, the campus you are on shows in the top bar. To change it, choose your name at the top right and pick a campus under **Switch campus**. Every list (students, sections, enrollment requests, grade sheets, document requests) follows the campus you are on.

What a registrar account cannot do: change the school settings, modules and activity types (administrators do that), approve grade sheets or grade changes (the dean does that: see [the dean's guide](dean)), and add teacher accounts.

## Walkthrough

Use the demo school to try the whole job once. Sign in as `registrar.demo` (password `demo1234`). You are Rosa Villanueva, registrar at the Main Campus and at Sipocot.

### 1. Approve a request

1. On the ATLAS home page, choose **Admin panel** in the row of systems. The **Dashboard** lists under **Waiting for you** the enrollment requests to review, the waitlist of IT210 A and the applicants to admit, each with how long it has waited. Beside it are the seats taken this term and the term's dates.
2. Open **Enrollment requests**. The **Pending approval** tab lists every request waiting for you.
3. Type `Carlo` in the search box. Carlo Reyes has asked for a seat in PE101 A. Choose **Approve**. He is now enrolled.

![Enrollment requests, pending approval](registrar-enrollment.jpg)

### 2. Look at a waitlist

1. Open the **Waitlisted** tab. IT210 A is full (3 of 3 seats), and four students are in line, numbered in the order they joined.
2. Choose **History** on one of them to see every step of the request.

![The waitlist of a full section](registrar-waitlist.jpg)

### 3. Admit two applicants

1. Open **Applicants**. Choose **Admit** next to Lea Fernandez. The window shows what she gave when she registered (student type *Transferee*, sex, birth date, citizenship); her **Program** is the one she applied for, BSBA, and her **Year level** 2. Choose **Admit**. She gets a student number and can sign in at once, and her answers are on her record in Academic.
2. Admit Nico Valdez the same way.

![Applicants waiting to be admitted](registrar-applicants.jpg)

### 4. Look at the terms

1. Open **Terms**. You see two terms named as a school names them, for example *2nd Semester, AY 2025–2026* and *1st Semester, AY 2026–2027* (the demo names them from today's date), with each term's enrollment window, drop deadline and class dates. *Current* marks the term everyone sees first.

### 5. Open ATLAS Academic

1. Choose **ATLAS home** in the sidebar and open the **Academic** tile. The **Dashboard** lists the office's work under **Waiting for you**: grade sheets to post, document requests, students to assess, students to give a curriculum or missing requirements. Each line says how long it has waited and since when (*4 days, since 13 December*); **Enlisted students to assess** says when enrollment closes instead (*in 20 days*). Under the rule, **With others** shows what waits on someone else: what you sent (a grade sheet waiting for the dean's approval, a grade change for a second person) and a draft curriculum the dean has still to finish, with the students waiting for it. These are not counted in the office's total at the top. Beside it are this term's registration and the dates coming up.
2. Choose **Document requests to work on**. A side sheet lists the open requests, what each waits for, and those still waiting for payment at the cashier. Press **Esc** to close it.

![The Academic dashboard](registrar-academic-dashboard.jpg)

### 6. Post a grade sheet

1. Choose **Approved grade sheet to post**. **ED101 P** opens: the dean has approved it. Under each name is the student's registration for that term; the sheet says *5 students are not officially enrolled*.
2. Choose **Post to records**. The window says 5 grades go to the record and lists the 5 students who are not officially enrolled, left out. Leave them unticked and choose **Post**.
3. The 5 grades are on the students' permanent records and locked; the other 5 rows say **Not posted**. **Post the rest (5)** posts them later, once they are officially enrolled (or now, ticked, with a reason).

![An approved grade sheet, ready to post](registrar-grade-sheet.jpg)

### 7. Read a student's evaluation

1. Open **Students**, search for `Carlo` and open **Carlo Reyes**.
2. Open the **Evaluation** tab: his record compared with the BSIT 2026 curriculum, the subjects he can take next, and his back subjects.

![Carlo Reyes's evaluation](registrar-evaluation.jpg)

### 8. Print a transcript and release a request

1. On Carlo's record, open the **Documents** tab and choose **Transcript of Records**. There is no paid request for it, so ATLAS asks why: pick *Registrar's file copy* under **Reason for printing** and choose **Print**. The transcript opens with a code and a QR code, and the reason in its footer.
2. Choose the link under the title (it ends in `/verify/` and the code): that page is what anyone sees when they check the document.
3. Open **Document requests**. Carlo's request for 2 copies of his Transcript of Records is *Requested*; under the fee is its order of payment (*OP2026-00003 · Unpaid*). He pays it at the cashier, and the request becomes *Paid* by itself.
4. Angela Cruz's Certificate of Grades is already *Paid* (its O.R. number is under the fee). Choose **Start processing**, then **Ready for release**, then **Release**. Check the name under **Released to** and choose **Release** again.
5. Paolo Garcia's request is *Ready for release*, but his name has **Hold: Library**. Choose **Release**: the window asks for a reason to override the hold. Choose **Cancel**: he sees the library first.

![Document requests](registrar-document-requests.jpg)

### 9. Download a report

1. Open **Reports**. The **Enrollment list** shows everyone enlisted this term, with each one's registration status.
2. Choose **CHED list CSV** or **FHE billing CSV**, at the top right of the page, to download the file. The FHE billing CSV lists the officially enrolled students only; tick **Include assessed students**, after the filters, to add those assessed but not yet officially enrolled.

### 10. Assess a student and give the order of payment

1. Open **Fee schedules**. The demo term has three: one for all programs and year levels and one for BSCS (both *Approved*), and one for first-year BSA *Waiting for approval* by the accountant.

![Fee schedules for the term](registrar-fee-schedules.jpg)

2. Open **Assessments** and pick **Not assessed** in the list that says **All**. Open **Kevin Navarro**: his record opens on the **Fees** tab.
3. Choose **Assess**. ATLAS works out his fees from his subjects (PE101) and the approved schedule: tuition, the miscellaneous and other school fees, and the PE uniform. Free higher education covers every line marked **FHE**; the PE uniform is left to pay.
4. Under **Free higher education**, each rule says *Met*. Choose **Confirm**.
5. Under **Scholarships and grants**, choose **Add**, pick *Tertiary Education Subsidy (TES)*, type `200` under **Amount or percentage**, tick **Subject fees** and choose **Add**. The assessment now says it is out of date: choose **Re-assess**.
6. Choose **Order of payment**, then **Make it**. Kevin's order of payment is in the cashier's queue; once he pays, he is *Officially enrolled*.

![A student's Fees tab: the assessment, free higher education, the TES grant and the order of payment](registrar-student-fees.jpg)

## How to…

### Approve, reject or drop enrollments

1. Open **Admin panel → Enrollment requests**.
2. On **Pending approval**, choose **Approve** to enroll the student, or **Reject** and add a note for the record (for example, *Missing requirements*).
3. To approve several at once, tick their boxes (or **Select all shown**, which follows the search box), choose **Approve selected**, check the list of students and choose **Approve**. A request that can no longer be approved is skipped, and ATLAS says why.
4. To drop an enrolled student, open the **Enrolled** tab (or the section, or the student) and choose **Drop**. Add a note if you like.

The result: the request moves to its new status, and every step is kept under **History** with who did it, when, and the note. When a seat frees up (a drop, a rejection or a withdrawn request), the first student on that section's waitlist moves up on their own. If requests need approval, the student moves up to *Pending approval* and waits for you again.

### Manage a waitlist

1. Open **Admin panel → Enrollment requests → Waitlisted**. Each section's line is shown in order; *#1 in line* is next.
2. To take a student even though the section is full, choose **Enroll over capacity**, then confirm.
3. To remove a student from the line, choose **Reject**.

You can also open the section under **Sections**: it lists *Enrolled*, *Pending approval*, *Waitlist (in order)*, *Completed* and *Dropped or rejected* students. Raising the section's **Capacity** (**Edit section**) moves students up from the waitlist into the new seats. From the Admin panel's dashboard, **Add seats** on a full section's side sheet changes the capacity alone and says first who moves up (see [Administrator](admin)).

### Add a student to a section yourself

1. Open **Admin panel → Enrollment requests** and choose **Add a student to a section** (or open the student and choose **Add to a section**, or open the section and choose **Add a student**).
2. Choose the **Student** and the **Section**. Fill in **Note (optional)** if useful, for example *Cross-enrollee*.
3. Tick **Override the rules: prerequisites, unit limit, schedule conflicts and a full section** only when you mean to.
4. Choose **Add**.

The result: the student is enrolled without an approval step. The enrollment window and the enrollment key do not apply to you. Without the override, the other rules still apply, and a full section puts the student on its waitlist.

### Admit or decline an applicant

New students register themselves with **Register account** on the ATLAS home page (see [Getting started](getting-started#register-as-a-new-student)). Their accounts wait under **Applicants** until you decide.

1. Open **Admin panel → Applicants**. Each row shows the applicant's name, with the parts as they typed them under it (title, last name, first name and middle name); their email and mobile number; when they registered and their preferred campus; and the program they applied for.
2. Choose **Admit**. The window shows the **Title**, **Last name**, **First name**, **Middle name**, **Email**, **Mobile number** and **Campus**, and what the school's registration fields asked: **Student type**, **Sex**, **Birth date**, **Citizenship**, **LRN**, **Home address** and **First undergraduate degree**. The **Program** is the one they applied for and the **Year level** the one they enter; change either if you admit them to another.
3. Choose **Admit**. Or choose **Decline**, write the reason (it is kept on record), and choose **Decline**.

The result: an admitted student gets a student number, is told on the bell at their first sign-in, and signs in with their email (or the username ATLAS made from it). Their names, mobile number and answers (student type, sex, birth date, citizenship, LRN, address, first degree) are on their record in **Academic → Profile**, ready for free higher education, the UniFAST billing, the COR and the transcript; what you had already typed there is kept. People can register only while **Registration** is switched on under **Settings & branding**, which an administrator controls, with the fields it asks (see [the administrator's guide](admin#choose-what-create-student-account-asks)).

> **Note:** Each email can belong to one account only, so a student who registers twice is told the email already has an account. A student needs a program before you assess them.

### Add a student account

1. Open **Admin panel → Students** and choose **Add student**.
2. Fill in **Full name** and **Username**. Leave **Student number** blank to number the student automatically. Choose the **Program** and **Year level**, and the **Campus** if your school has several.
3. Type a **Temporary password** of at least 8 characters, and leave **Ask them to choose their own password when they first sign in** ticked.
4. Choose **Save** and give the username and password to the student.

On the student's page you can **Edit** the account (or set it to *Disabled (cannot sign in)*), **Reset password**, see the full enrollment record with final grades, and link parents and guardians. To make a parent or guardian account, use **Parents & guardians → Add parent or guardian**. A parent who also has a child at a campus you do not cover shows only your campus's students, and their account (edit, password) is changed by an administrator or a registrar of every one of those campuses: it opens records you cannot see.

### Start a term

There is no "copy last term's sections" yet: each section of the new term is added by hand.

1. Open **Admin panel → Terms** and choose **Add term**.
2. Fill in the **Name** (for example *1st Semester 2026–2027*), **Enrollment opens** and **Enrollment closes**, **Classes start** and **Classes end**. Add a **Drop deadline** if students may drop classes themselves only until a date.
3. Leave **Status** on *Active*. Tick **Current term** now, or later when you are ready to switch everyone over (open the term with **Edit** and tick it then).
4. Choose **Save**.

![Adding a term](registrar-terms.jpg)

Then open its sections:

1. Open **Sections** and choose the new term in the term list at the top.
2. Choose **Add section**. Choose the **Course**, type the **Section** name (for example *A*), check the **Term**, and set the **Capacity**.
3. Choose the **Teacher**, the **Room**, the days under **Meets on**, and the times **From** and **To**.
4. Leave **Status** on *Open for enrollment*. Type an **Enrollment key** only if students must enter one to request the section.
5. Choose **Save**. Repeat steps 2–5 for every section of the term.

The result: while the enrollment window is open, students see the open sections under *Enrollment* in Learn and can request seats. Students and teachers see the current term first.

> **Important:** Terms, and which term is current, are the same at every campus. Agree on the date with the other campuses' registrars before you tick **Current term**.

> **Tip:** When the old term is over, open it with **Edit** and set **Status** to *Archived (hidden from students)*. A term with sections cannot be deleted.

### Close, cancel or change a section

1. Open **Admin panel → Sections**, open the section and choose **Edit section**.
2. Change what you need. **Status** has three choices: *Open for enrollment*, *Closed (registrar only)*, which stops students' requests but still lets you add students, and *Cancelled (drops everyone)*.
3. Choose **Save**.

A teacher cannot be given two sections that meet at the same time. Once students have enrolled, the section's course and term can no longer change.

### Copy class content from one section to another

Teachers copy their own classes' content in Learn. When a section changes hands, or a new teacher should start from a colleague's section of the same course, you can copy it for them.

1. Open **Admin panel → Sections**, open the section that should receive the content and choose **Copy or back up content**.
2. Under **Copy from a class**, pick another section of the same course at your campus, this term or an earlier one. Sections of other campuses are not listed.
3. Untick what should not come along, choose whether the dates **move to this term** or are **cleared**, and choose **Copy into this class**.

Lessons, resources, assignments and quizzes arrive as drafts for the section's teacher to check and publish. Students' work, scores, attempts and attendance are never copied. **Save as a file** and **Bring in a file** keep a section's content as a backup file or bring one in. The file holds quiz answer keys: keep it safe. To bring content from another campus, ask someone with access there for the file and use **Bring in a file**.

### Keep the catalog

- **Courses**: choose **Add course**. Give the **Code**, **Title**, **Units**, the **Prerequisites (must be passed first)** and the **Programs that take this course**. A course with sections cannot be deleted; set its **Status** to *Retired (no new sections)* instead.
- **Programs**: choose **Add program** with its **Code** and **Name**. A program with students in it cannot be deleted.

### Post a term's grades

Grades go: the teacher gives final grades in Learn and submits the grade sheet, the dean approves it (or returns it with a reason), and you post it.

1. Open **Academic → Grade sheets**. Choose **Show: Approved** to see the sheets waiting for you (or choose the item on the dashboard).
2. Open a sheet and check it. Under each name is the student's registration for the term (**Officially enrolled**, **Assessed**, **Enlisted** or **Not registered**); the sheet says how many are *not officially enrolled*.
3. Choose **Post to records**. The window lists the students who are not officially enrolled: they are left out. To post one anyway (a promissory note, for example), tick them (or the box at the top for all), and write the **Reason for posting them anyway**.
4. Choose **Post**.

![Posting a grade sheet: the students not officially enrolled are left out unless ticked, with a reason](registrar-post-grades.jpg)

The result: each posted grade goes to the student's permanent record and is locked; the others say **Not posted**. Once they are officially enrolled, open the sheet and choose **Post the rest**. A grade posted for a student who is not officially enrolled is kept in the audit with your reason. Only posted grades are on the transcript and the student's **My grades**. An INC gets a deadline to complete it (365 days after posting by default; see **Settings**). A sheet marked *Returned to the teacher* shows the reason; the teacher fixes it and submits again.

> **Note:** The rule is a setting, **Grades post only for officially enrolled students** (on by default; Academic → Settings → Enrollment workflow). Off, every grade posts with the rest. Nobody is taken out of a class: students who are still paying attend and are graded as usual.

> **Note:** You can submit a sheet for a teacher: open a *Not started* or *Returned* sheet, tick **INC** for any student without a final grade, and choose **Submit grade sheet**. The button waits until every student has a grade or an INC.

### Complete an INC or correct a posted grade

1. Open **Academic → Students**, open the student, and open the **Grades** tab.
2. Next to the subject, choose **Complete INC** (for an INC) or **Change**.
3. Type the **Corrected final grade (%)**, or choose *Dropped* under **Or mark**. Write the **Reason**.
4. Choose **Ask for approval**.

The result: the change waits under **Grade changes** until the dean approves or rejects it. Someone other than the person who asked must approve it. Once approved, the record is updated and the old grade stays in its history (*Changed 1×*). From then on the corrected grade is the one that counts everywhere: the **Evaluation**, prerequisites when the student enrolls, and graduation. A grade corrected to a failing one no longer opens the subjects that need it, whatever the teacher first gave in Learn; a posted INC shows as *INC*, not as a subject being taken, until it is completed. Learn shows the corrected grade too, and the student and the parents who see grades are told that a grade was corrected (not which grade). The request and the decision are also kept in the sealed audit log, with the grade before and after, like graduations.

### Credit a subject for a transferee

1. Open the student's **Grades** tab and choose **Credit a subject**.
2. Choose the **Subject here**, type the **School where it was taken**, and add the **Code there**, the **Grade (1.00–3.00)** (leave it blank if the transcript gives none) and the **Term or year taken**.
3. Choose **Credit**.

The result: the subject counts as passed in the student's evaluation and shows on the transcript as *credited from* that school. Credited grades are not counted in the GWA. The credit is also kept in the sealed audit log, with who credited it.

### Keep a student's record up to date

1. Open **Academic → Students**. Use the list that says **All students** to find students with *No curriculum*, *Missing requirements* or *With an INC*.
2. Open a student. On **Overview**, tick each requirement as you receive it.
3. On **Profile**, set the **Program**, **Curriculum** (only posted curricula of the program are listed), **Year level** and **Student type**, the personal details and the educational background. Choose **Save**.

Every change is listed on the **History** tab with who made it and when.

### Issue a document and handle requests

1. To record a request at the window: on the student's **Documents** tab choose **New request**, choose the **Document**, **Copies** and **Purpose**, and choose **Create request**. A request with a fee gets an **order of payment** at once (the same number series as assessments'), in the cashier's queue; the student is told its number.
2. The student pays at the cashier. When the cashier issues the official receipt, the request becomes *Paid* by itself, with the O.R. number, and you are told on the bell.
3. Open **Academic → Document requests** and move each paid one along: **Start processing**, **Ready for release**, **Release** (type who received it). **Print** is there once a request is paid (or has no fee). **Cancel** asks for a reason, and cancels its unpaid order of payment.
4. To print a transcript or a certification without a request (your file copy, an official request from another school), open the student's **Documents** tab, choose the document, pick or type the **Reason for printing**, and choose **Print**.

A transcript's **Remarks** list the admission requirements the student has not submitted, as *Lacking: …* (for example *Lacking: PSA birth certificate*). They come only from the student's **Requirements**: there is no free-text remark, and once the requirement is ticked as submitted the next printout has no remark for it.

The result: every printout carries a code and a QR code. Anyone can check that it is genuine at `/verify/` followed by the code. A printout's footer names its request and O.R., or the reason it was printed without one; the reason is in the audit too.

> **Note:** A request made before its document's fee had a revenue item says *No order of payment yet*: pick the item under **Settings → Document fees**, then choose **Order of payment** on the request. **Paid outside ATLAS…** (typing an O.R. issued elsewhere, with the reason) shows only when **Record payments made outside ATLAS** is on in **Settings → Enrollment workflow** (off by default).

### Put a hold on a student, or lift it

The registrar and the offices given **Holds on students** (the accounting office, by default) put holds. An office is picked from a list (Registrar, Accounting, Library, Clearance; change it under **Settings → Enrollment workflow**).

1. Open the student's record. On **Overview**, under **Holds**, choose **Put a hold**.
2. Pick the **Office**, write the **Reason** (the student sees it), and choose **Put the hold**.
3. To lift it, choose **Lift** beside it, add a note if you like, and choose **Lift**.

![A student's record with a library hold: the notice at the top and the Holds card](registrar-holds.jpg)

The result: while a hold is active, the record says so at the top; **Release** of a document request and printing a transcript or certification are refused unless you give a **Reason for overriding the hold** (kept in the audit and on the printout). The student sees the hold and which office to see, and is told on the bell when it is put and lifted. The accounting office puts and lifts holds from **Finance → Student holds**.

> **Note:** A hold never hides the student's grades. Hiding them is not offered until the school's data protection officer answers whether it is allowed (a student's right to their own records).

### Record a graduation

A graduation record is what puts the graduation remark on a transcript. You record it; a second person (the dean or another registrar) confirms it.

1. Open **Academic → Reports** and choose the **Graduation** tab. **Candidates for graduation** lists the students whose curriculum is complete, or who are taking their last subjects now. *All passed* means every grade is on the posted record; *2 to post* means the teacher has given the final grades but their grade sheets are not posted yet. Post them first (**Grade sheets**): **Record graduation** appears once nothing is left to post, so the transcript never says *Graduated* above missing grades.
2. Beside the student, choose **Record graduation**.
3. Pick the **Date of graduation**.
4. Check **Honors**. ATLAS suggests it from the GWA of the whole record and says why. To record something else, pick it and type the **Reason, if the honors differ from what the rules give**.
5. Type the number of the resolution or special order that approved the graduates, and pick **Its date**. **On the transcript** shows the remark exactly as it will print.
6. Choose **Record and send for confirmation**.

![Reports, Graduation: a record waiting for a second person, the candidates and the graduates](registrar-graduation.jpg)

The result: the record is listed under **Waiting for a second person**, and you and the dean see a number beside **Reports**. The dean or another registrar chooses **Confirm** (or **Return** with what to fix; you then choose **Edit**). Nobody confirms a record they prepared, and an administrator's account cannot be the second person. Once confirmed, the student is under **Graduates** and every transcript printed afterwards ends with the remark.

![A transcript with old records marked † and the graduation remark after the last term](registrar-graduation-tor.jpg)

> **Note:** The remark cannot be typed. Its wording, the authority it cites and the honors rules are under **Settings → Graduation**; ATLAS fills in the degree, the major, the honors, the dates and the number. A record cannot be confirmed before its date of graduation, or without the number when the wording has one.

### Correct or cancel a graduation record

1. Before it is confirmed: choose **Edit** to change it, or **Cancel** and give the reason.
2. After it is confirmed: under **Graduates**, choose **Correct**.
3. Choose **Correct a value** or **Cancel the record**, and choose **Continue**.
4. Change the values, write the **Reason for the correction**, and choose **Ask for the correction**.

![Correcting a confirmed graduation record: correct a value or cancel the record](registrar-graduation-record.jpg)

A correction keeps to what a confirmation checks: the date of graduation cannot be a day still to come, and the number of the resolution or special order cannot be left empty when the school's wording cites it.

The result: the correction waits for a second person, who chooses **Approve** or **Reject**. Until then the transcript prints the record as it was. **History** on a graduate's row lists every step with who did it, when and why; nothing is deleted, and a cancelled record is kept, marked cancelled.

### Import old records from a file

Old records are grades from before ATLAS (the registrar's ledgers, an earlier system). Each import is a batch that a second person approves.

1. Open **Academic → Old records** and choose **Import a file**.
2. Choose **Download the template** to see the columns: `student_no`, `term`, `subject_code`, `subject_title`, `units`, `grade`. Write the term as the old record names it (for example `First Semester 2019-2020`). A grade is 1.00 to 5.00, or INC, DRP, P or F.
3. Pick the **CSV file**. ATLAS reads it and shows a preview: **Ready to import**, **Rows with errors** (each with its row number and why) and **Subjects not in the catalog**. Nothing is saved yet.
4. Correct the rows with errors in the file and pick it again, until none are left.
5. Type **Where these grades come from** (for example `Registrar's ledger, school year 2019-2020, book 3`): the approver checks the batch against it.
6. Choose **Send … for approval**.

![Old records: one batch approved and one waiting for approval](registrar-old-records.jpg)

The result: the batch gets a number (*OR-2026-0001*) and waits under **Old records**. Its grades are on no record until the dean or another registrar opens it and chooses **Approve**; **Reject** needs a reason and leaves nothing on any record. The batch page shows a **Checksum** of its rows, sealed with a key only the ATLAS server holds: a batch whose rows were changed outside ATLAS no longer matches it and cannot be approved. At approval ATLAS also finds each student again from the student number, and refuses the batch if a number now belongs to someone else.

![An approved batch: its checksum, its source, the grades and the log](registrar-old-records-batch.jpg)

> **Note:** ATLAS reads CSV files only. From Excel, choose **Save As → CSV UTF-8** first. One file holds at most 5,000 rows and 1 MB; split a larger one by school year. Each student must already have an account with the same student number.

> **Important:** A subject code that is not in today's catalog is kept as the old record has it: it shows on the record and the transcript but does not count for the curriculum or for prerequisites. While the batch waits, open it and pick the **Subject here** under **Subjects not in the catalog** to make it count. Everyone who prepared the batch or changed it while it waited is kept as one of its preparers (**prepared by** on the batch page lists them), and none of them can approve it: if you prepare a batch and the other registrar matches a subject, the dean approves.

### Type a paper record for one student

1. Open **Academic → Old records** and choose **Type a paper record**, then pick the **Student**. Or open the student's **Grades** tab and choose **Enter old records**.
2. Type one row for each subject: the term as on the record, the subject code, the descriptive title, the units and the grade. A code in today's catalog fills in its title and units. **Add a row** adds more; rows left empty are ignored.
3. Choose **Check**. ATLAS shows the same preview as for a file.
4. Type **Where these grades come from** and choose **Send … for approval**.

![Typing a student's old records from the paper record](registrar-old-records-type.jpg)

The result: a batch of that one student's grades waits for a second person, as an imported file does.

### Correct or reverse approved old records

1. To correct one grade: open the student's **Grades** tab and choose **Change** beside the old record. Type the corrected grade and the **Reason**, and choose **Ask for approval**. The dean decides it under **Grade changes**.
2. To take back a whole batch: open it under **Old records**, choose **Reverse the batch**, write the **Reason**, and choose **Reverse the whole batch**.

The result: a reversed batch stays in the list, marked *Reversed*, with the reason, and its grades are off the records. A batch is reversed only whole. ATLAS refuses once a transcript or certificate of grades was issued for one of its students, one of its grades was corrected, or a graduation was recorded for one of its students: from then on, correct each grade as in step 1.

### Keep basic education records and print the SF10

This part is for the laboratory high school (Grades 7 to 12). It is off until an administrator switches it on (Admin panel → **Modules** → **Basic education records**); **Basic education** then appears in your menu. Learners here are records, not accounts: they do not sign in, and neither do their parents.

1. Open **Academic → Basic education** and choose **Setup** once: type the name of the school as it prints on the SF10, its **School ID**, **District**, **Division** and **Region**, and check the **Learning areas (Grades 7 to 10)**. Choose **Save**.
2. Choose **Add a learner**. Type the **LRN (12 digits)** and the name as on the PSA birth certificate, pick the **Date of birth** and the **Eligibility for enrolment**, and choose **Add**.
3. On the learner's page choose **Add a school year**. Pick the **Grade level**, type the **School year** (`2025-2026`), the **Section** and the **Adviser** (for Grades 11 and 12 also the **Semester** and the **Track and strand**), and choose **Open the record**.
4. Type the quarterly grades: whole numbers from 60 to 100. Choose **Save**. ATLAS works out each final rating, the general average and whether the learner is promoted.
5. To type one quarter for a whole section, go back to **Basic education**, choose the class under **Classes**, choose the quarter, type the grades and choose **Save quarter**.
6. When the school year is complete, choose **Finalize** on the learner's record. A finalized record changes only by a correction that a second person approves: see [Correct a finalized school year](#correct-a-finalized-school-year).
7. Choose **SF10 (Junior high)** or **SF10 (Senior high)**, then **Print**.

![A learner's record: eligibility and the quarterly grades of a school year](registrar-basic-ed.jpg)

![The SF10 for junior high school, ready to print](registrar-sf10.jpg)

The result: the SF10 (Learner's Permanent Academic Record, formerly Form 137) prints in DepEd's layout with the learner's information, eligibility, one scholastic record for each school year, remedial classes and the certification.

> **Important:** Learners are minors. Only accounts with **Basic education records** (the registrar, by default) see them. Every SF10 opened, every learner's record opened and every class's grades opened is kept with who opened it and when, and so is every change, with what a learner's name, LRN or date of birth was before. These entries are also written to the sealed audit trail (a file of its own that a restore does not replace), and are never trimmed from the learner's **History**.

### Correct a finalized school year

A finalized school year is the learner's permanent record, so one person cannot change it alone.

1. On the learner's page, choose **Correct** on the finalized record.
2. Change the grades or the details, type the **Reason for the correction** and choose **Save**. Nothing changes yet: the record and the SF10 stay as finalized, and a notice on the record shows what would change.
3. Another person with **Basic education records** opens the learner and chooses **Approve the correction**, or **Reject** with a reason. You cannot approve your own correction, and an administrator's account cannot be the second person. You may **Withdraw** a correction you asked for.

The result: once approved, the record changes and keeps what the grades were, the reason, who asked and who approved. If only one account at your campus has **Basic education records**, ask an administrator to give the permission to a second person (**Roles & permissions**).

> **Note:** Grades follow DepEd Order No. 8, s. 2015: a final rating is the average of the quarters, rounded to a whole number; MAPEH is the average of its four parts; 75 passes. In Grades 7 to 10, a learner who fails one or two learning areas takes remedial classes (type the **Remedial** mark; the recomputed final grade is the average of the two), and one who fails three or more is retained.

### Build or post a curriculum

1. Open **Academic → Curricula** and choose **New curriculum**.
2. Choose the **Program**, type the **Series** (the year it takes effect), and choose **Start from**: *Empty terms* or a copy of an existing curriculum. Choose **Create**.
3. In each term, use **+ Add a subject…**. Add terms with **Add a term**. Fix any prerequisite warnings shown at the top.
4. Choose **Post**. A posted curriculum is locked; later changes go into a new series (**New series from this**).

Deans do the same work; see [the dean's guide](dean).

### Run a report

1. Open **Academic → Reports** and choose a tab: **Enrollment list**, **Summary**, **Failing & INC**, **Dean's list**, **Graduation**, **Assessment summary** (by program and year: total, free higher education, scholarships, net, collected, balance), **FHE beneficiaries** or **Unpaid orders**.
2. Pick the **Term** and any filters.
3. Choose **Print** (A4), or the CSV button, at the top right of the page: **CHED list CSV** and **FHE billing CSV** on the enrollment list, **CSV** on the others. The buttons and the filters are left out of the printout.

The **FHE billing CSV** (UniFAST Form 2) has lecture and laboratory units and, from each student's assessment, the tuition, the other school fees and what free higher education covers. It lists the officially enrolled students only; tick **Include assessed students**, after the filters, to add those assessed but not yet officially enrolled. The exact current UniFAST template is to confirm with a sample.

### Change the academic settings

Open **Academic → Settings**:

- **Grading scale**: from the final percentage to the grade, and the **Lowest passing grade** (3.00 by default). **Add a band** adds a row and **×** removes one; ATLAS refuses a scale where a higher percentage gets a worse grade, two bands start at the same percentage, or nothing starts at 0%. **Restore the default scale** puts back 1.00 to 5.00 with passing at 3.00. Choose **Save scale**. Grades already posted keep the equivalent they were posted with.
- If the scale's passing line and Learn's **Passing grade (%)** (Admin panel → Settings & branding) differ, the scale shows a warning: make them the same so Learn and the permanent record agree.
- **Rules and signatory**: the INC deadline (30 to 1000 days), the dean's list rules (the "no grade lower than" rule cannot be a failing grade), the registrar's name and title on documents, and under **Document fees** each document's fee and the **Revenue item** of Finance's fee list it is collected under (a request gets its order of payment only once its fee has one). Choose **Save**.
- **Graduation**: the **Wording of the graduation remark**, **The authority it cites** (for example *Board of Regents Resolution No.*) and the **Honors at graduation** table (the GWA and the lowest grade each needs). An example shows how the remark will read. Choose **Save**. Confirmed records keep the wording they were confirmed with.
- **Enrollment workflow**: **Grades post only for officially enrolled students** (on), **Record payments made outside ATLAS** (off), the **Offices that put holds** and the **Reasons for printing without a request**. Choose **Save**.
- **Admission requirements**: tick the student types that must submit each one; **Add** a new one. Choose **Save requirements**.
- **Colleges**: **Add college** with its code, name, dean and programs.

The buttons under **On this page** jump to each card. Each card has its own **Save**; if you leave with changes you did not save, ATLAS asks first.

An administrator decides who may change these settings (Admin panel → **Roles & permissions**), and sees every change you make in the Settings center's history.

### Prepare a fee schedule and submit it

A fee schedule lists the fees for one term at your campus, for all programs and year levels or for one program, one year level, or both. The most specific approved schedule applies to a student: program and year level, then program, then year level, then all programs and year levels. Make one for all programs and year levels first, and more specific ones only where the fees differ.

1. Open **Academic → Fee schedules** and choose **New schedule**.
2. Pick the **Term**, the **Program** and **Year level** (or *All programs*, *All year levels*), a **Name** if you like, and under **Start from** an empty schedule or a copy of another. Choose **Create**.
3. Under **Fee lines**, each line has a **Kind**: *Tuition* (per lecture unit), *Laboratory* (per laboratory unit, or per subject with a laboratory: see the rules), *Miscellaneous* and *Other school fees* (once per student), or *Subject fees* (once per student taking the subject you pick). Type the **Fee**, the **Amount (₱)** (at most 2 decimals), and pick the **Revenue item (Finance)** it is collected under, from Finance's fee list.
4. **FHE** is ticked when free higher education covers the line: by default tuition, laboratory fees and the fees RA 10931 names (library, computer, school ID, athletic, admission, development, guidance, handbook, entrance, registration, medical and dental, cultural). Change it where your school's rule differs; which fees are covered is to confirm against RA 10931 and the school's policy.
5. Choose **Add a line** for more, **×** to remove one, then **Save lines**.
6. Choose **Submit for approval**.

A schedule for one program or year level takes the place of the general one for those students. If it lacks a kind of fee the general one has, ATLAS warns you before you submit (*This schedule has no miscellaneous fees; the general one does*), and the accountant before approving. Add the missing lines, or submit if they are left out on purpose.

The result: the schedule is *Waiting for approval* and cannot be changed. The accountant approves it, which locks it, or returns it with a note (*Returned*): fix it and submit again. Only approved schedules are used for assessments. **CSV** downloads the lines.

### Change an approved fee schedule, or copy it to the next term

1. Open the schedule and choose **New version**. A draft copy opens; the approved one stays in use until the new version is approved.
2. Change the lines, **Save lines** and **Submit for approval**. When the accountant approves it, the old version shows *Replaced by a newer version*; assessments made with it keep it.
3. To prepare the next term, choose **Copy to another term**, pick the term and choose **Copy**: a draft with the same lines.

### Assess a student

A student is *Enlisted* once enrolled in sections, *Assessed* once you assess them, and *Officially enrolled* when the assessment is paid as the rules require (or nothing is left to pay).

1. Open **Academic → Students**, open the student and the **Fees** tab (or open them from **Assessments**). Pick the **Term**.
2. Choose **Assess**. The assessment lists each fee with its basis (*7 lecture units × ₱200.00*), the **Total assessment**, **Less: Free Higher Education (RA 10931)**, less each scholarship, and the **Net payable**.

The result: the assessment is kept as it is, with the schedule version it used. When the subjects, the schedule, free higher education or the scholarships change, it says *out of date*: choose **Re-assess**. The earlier one is kept under **History** as *Superseded*. To assess many students at once, open **Assessments** and choose **Assess all not yet assessed**: students whose free higher education is not decided yet, or who have no program, are left out and listed above the table with the reason.

> **Note:** A student needs a **Program** (Profile tab) before Assess: the fee schedule and free higher education depend on it.

### Decide free higher education

Decide it before billing: no order of payment is made while free higher education needs your review (the setting **Order of payment only after the FHE decision**, on by default). ATLAS checks each rule from the record: **Filipino citizen** (the **Citizenship** on the **Profile** tab, from registration), **first undergraduate degree** (the **Earlier bachelor's degree** field, else the student's answer to **First undergraduate degree?**), **within the maximum residency** (semesters taken against the program length plus a year) and **not disqualified**. Each says *Met*, *Not met* or *Not known*.

1. On the student's **Fees** tab, under **Free higher education**, read the rules.
2. To agree with ATLAS, choose **Confirm**.
3. To decide otherwise, or when a rule is *Not known*, choose **Decide…**, pick *Eligible* or *Not eligible*, write the **Reason**, and choose **Save the decision**.
4. To mark a disqualification (for example the school's retention policy), choose **Disqualification…** and tick it.
5. **Re-assess** so the assessment follows.

Every decision is kept with your name and reason, on the **History** tab too. **Back to the rules** lets ATLAS decide again.

### Add a scholarship or grant

1. On the student's **Fees** tab, under **Scholarships and grants**, choose **Add**.
2. Pick the **Kind** (TES, TDP, CHED, local government, private sponsor), the **Sponsor** and **Reference no.** if any, whether **It gives** an amount or a percentage, and the **Amount or percentage**.
3. Tick the **Fee lines it covers** (none ticked: every line), and choose **Add**. Then **Re-assess**.

A scholarship applies after free higher education, in the order added, and never takes the net payable below zero. **Remove** asks for a reason. **Academic → Scholarships** lists them all for a term.

### Give an order of payment, or cancel one

1. On the assessed student's **Fees** tab, choose **Order of payment**, then **Make it**. While free higher education is not decided, the button waits and the tab says *No order of payment yet* with what to do: complete the record, or **Confirm** or **Decide…**, then re-assess. It gets the next number (*OP2026-00001*; the format is under Admin panel → Settings → Numbering) and lists the fees still to pay, net of free higher education and scholarships.
2. The student pays at the cashier, who issues the official receipt in Finance. The payment shows under **Orders of payment** (*Partly paid*, *Paid*) and on the student's **Paid** and **Balance**.
3. To cancel an unpaid one, choose **Cancel** and give the reason. An order of payment with an official receipt cannot be cancelled. Re-assessing cancels an unpaid one by itself.

To bill many students at once, open **Assessments** and choose **Orders of payment**: one for each assessed student with a balance and no open order. Students whose free higher education is not decided are left out and listed.

You see the payments but do not take them: that is the cashier's.

### Mark a registration officially enrolled

By default a student is officially enrolled when the net payable is paid in full, or is zero. Under **Fee schedules → Rules** this can be a down payment instead. As an exception (a promissory note, for example), choose **Officially enroll…** on the **Fees** tab, write the **Reason** and confirm. The reason is kept on the record.

The status shows on the record, in the **Students** list (filter *Officially enrolled*), on the enrollment list and on the Certificate of Registration, which also shows the assessment, the free higher education line and the net payable.

### Import UniFAST's validation file

1. Open **Academic → Scholarships** and choose **Import UniFAST file**.
2. Choose the CSV file, what **UniFAST validated** (*Free higher education* or a kind of grant) and, if needed, the **Values that mean "validated"**. Choose **Preview**.
3. Check **The file's columns**: ATLAS guesses the student number, names and result columns from the header; pick another column if it guessed wrong, and choose **Preview** again.
4. Read the preview: each row is *Validated*, *Not validated* or *Not matched* (no such student at this campus), and the students on record but missing from the file are *Not found*. A row for a student with no grant of that kind is only noted, unless you tick **Add missing grants from the file** (off by default): then a validated row gets the grant, of the file's amount (pick its **Grant amount** column) or of the **Amount for grants added from the file**. Choose **Import**.

The result: each student's grant (or free higher education) shows the UniFAST result; **Report** lists them. Each grant added from the file is kept in the audit, with the file's name. Nothing is saved before **Import**, and only who was matched and the result are kept, not the file. A file is at most 2 MB and 5,000 rows.

### Export the faculty evaluation list

The faculty evaluation needs to know who evaluates whom: each section and subject, its teacher, and the students officially enrolled in it.

1. In the Admin panel, choose **Faculty evaluation export** (under **Enrollment**).
2. Pick the **Term**, the **Column profile** (or *ATLAS standard columns*) and the **Format**: *CSV (spreadsheet)* or *JSON*.
3. Pick the **Layout**: **Student and teacher pairs** (one row per student per section) or **Sections only** (one row per section, with the number of students). Leave **Only officially enrolled students** ticked unless the evaluation office asks for everyone enrolled.
4. Under **Columns**, give each column the **Heading in the file** the evaluation system expects; use the arrows to reorder, the bin to remove and **Add a column…** to add one (for example **Employee no.**, **Program**). The student is in the file as the **Evaluator token** unless you replace it with **Student no.** and **Student**; one file never has the token together with the number or the name, because that file would match every token to a student. **Save as a profile** keeps the layout for next time; **Update** changes the profile you picked.
5. Check the **Preview**: the numbers of sections, teachers, students and rows, and the first rows.
6. Choose **Export CSV** (or **Export JSON**), write what it is for and **Who receives the file** (the office or system, and the person), and choose **Export**. The file downloads.

![The faculty evaluation export, with a column profile](registrar-evaluation-export.jpg)

The result: the file is saved on your computer for the evaluation office; ATLAS sends it nowhere itself. **Exports made** lists each export with who made it, when, the purpose, who received it and a fingerprint of the file, and the audit log has it too. Sections without a teacher are left out (the preview says how many). The teacher's employee number comes from their account or their employee record in ATLAS People.

### Change the fee and free higher education rules

Open **Academic → Fee schedules → Rules**: the **Laboratory fee** basis, **Officially enrolled when** (paid in full, or a down payment and its percentage), **Order of payment only after the FHE decision** (on), the values UniFAST's file uses for "validated", the free higher education rules (each can be switched off), the years allowed beyond the program length, the reasons for disqualification, and the scholarship and grant types. Each is a default, marked *To confirm*: to confirm against RA 10931 and the school's policy. Choose **Save the rules**. The accountant can change them too; the Settings center keeps the history.

### Keep Academic's and Learn's forms

You keep the forms Academic and Learn give their people to download (an enrollment form, a request for a document, an excuse letter template) in **Document circulation**. Open it from **Admin panel → System → Document circulation** (also under **System** in Academic), or from **Document circulation** in the row of systems on the ATLAS home page. You see only Academic and Learn.

![Document circulation for the registrar: Academic's and Learn's forms](registrar-document-circulation.jpg)

1. The forms the screens ask for are listed already, as **Awaiting file** (the enrollment form **T-49**, the request for a document **T-60**, the change of grade / INC form **T-62**, the excuse letter **T-50**, and the layouts of the transcript and certifications). Choose **Show them** on the *awaiting a file* card, then **Upload the file** on a form's row, choose your office's file and choose **Upload and publish**. Mark a form your school does not use **More → Not used here**. (In the demo school most of these forms already have a demo file; six still await theirs and one is marked Not used here, so **Show them** lists a few.)
2. To add another form, choose **Upload a form**, choose the file, type the **Title**, pick the **Module** and **Category**, type the **Form code / revision** your office uses, tick who may see it (tick **Public** for one new students need before they have an account), and choose **Publish now** or **Keep as a draft**. Choose **Upload**.
3. When a form changes, choose **New version** on its row, choose the new file, type a **Change note** and choose **Upload version**. Students and teachers get the new one at once, on **Forms & downloads** and through **Get the form** (for example on **Request a document** and on a student's **Requirements**).
4. To get an earlier version back, pick it under **Versions** and choose **Download** beside it, or choose **More → Restore a version**.
5. To take a form out of use, choose **More → Retire**; it stays in the list with its versions.

Each row shows its tag, and who uploaded the current version and when. See [Keep the school's forms](admin#keep-the-school-s-forms-document-circulation) for the details.

### Answer chats for the registrar's office

People write to the registrar's office from the chat button (**New → Write to an office**). Everyone who works there at the person's campus sees the chat, and any of you can answer.

1. Choose **Chat** in the top bar. A chat for the office shows the person's name, with the office's name under it.
2. Open it. The line *You answer for …* reminds you that the person sees your name and the office.
3. Type the answer and press `Enter`.

To write first to a student, parent or teacher at your campus, choose **New**, type part of their name in **Find a person**, and choose them under **Write for your office**. See [Chat with someone](getting-started#chat-with-someone).

## Screens at a glance

### Admin panel (ATLAS Learn)

| Screen | What it is for |
|---|---|
| **Dashboard** | What waits for you (requests, waitlists, applicants, students without a section), the fullest and emptiest sections, seats taken, the term's dates, the latest enrollment activity |
| **Enrollment requests** | Approve or reject requests, handle waitlists, drop students, add a student to a section, each request's history |
| **Applicants** | New students who registered from the sign-in page, with their title, name parts, email, mobile number and campus: admit or decline |
| **Students** | Student accounts, each with their enrollment record, final grades and linked parents |
| **Parents & guardians** | Parent and guardian accounts, the students each follows, and what each may see |
| **Teachers** | Teacher accounts and their sections (view only) |
| **Faculty evaluation export** | A term's sections, subjects, teachers and officially enrolled students as CSV or JSON for the faculty evaluation system; column profiles and the log of exports (see [Export the faculty evaluation list](#export-the-faculty-evaluation-list)) |
| **Sections** | Courses offered in a term: teacher, schedule, room, seats, waitlist, enrollment key, status |
| **Courses** | The catalog: codes, titles, units, prerequisites, programs |
| **Terms** | Each term's enrollment window, drop deadline, class dates, and which term is current |
| **Programs** | Degree programs students belong to |
| **School calendar** | The campus's school events, holidays, exams and term dates; add an event on a day (see [Plan the school calendar](admin#plan-the-school-calendar)) |
| **News & events** | School news posts and events on everyone's home page |
| **Campuses** | The school's campuses (view only) |
| **Modules** | What students, teachers and parents get in Learn (view only; administrators change it) |
| **Activity types & grading** | Activity types and grade weights, who sets the weights and the policy each term keeps (view only) |
| **Settings & branding** | School details, passing grade, enrollment rules, student applications (view only) |
| **Home page & systems** | The tiles on the ATLAS home page (view only) |
| **System → Document circulation** | Academic's and Learn's forms: upload, new versions, **Versions**, restore, retire (also in the row of systems on the ATLAS home page) |
| **ATLAS home** | Back to the ATLAS home page |

### ATLAS Academic

| Screen | What it is for |
|---|---|
| **Dashboard** | What waits for the office and what is with others, registration this term, the dates coming up, officially enrolled students by program, this term's grade sheets |
| **Students** | Student records: overview, evaluation, grades, fees, documents, profile, history; the registration status; export to CSV |
| **Grade sheets** | Every class's grade sheet from submission to posting; post approved sheets |
| **Grade changes** | Rectifications and INC completions and whether each was approved |
| **Document requests** | Requests from students and the window, from requested (an order of payment at the cashier) to released; holds |
| **Old records** | Grades from before ATLAS: import a CSV file or type a paper record, in batches a second person approves; reverse a batch |
| **Basic education** | The laboratory high school, when the module is on: learners of Grades 7 to 12, quarterly grades, the SF10 |
| **Assessments** | Each student's registration for a term: not assessed, assessed, officially enrolled, out of date, FHE to review; assess all; orders of payment for all; CSV |
| **Scholarships** | Scholarships and grants of a term, and UniFAST's validation files |
| **Fee schedules** | The fees per term, program and year level: prepare, submit, new versions, copy to the next term; **Rules** |
| **Curricula** | Each program's prospectus by series: draft, posted, retired |
| **Reports** | Enrollment list (CHED and FHE CSV), summary, failing and INC, dean's list, graduation (candidates, graduation records, graduates), assessment summary, FHE beneficiaries, unpaid orders |
| **Settings** | Grading scale, INC and dean's list rules, the graduation remark and honors, document fees and their revenue items, signatory, the enrollment workflow rules, admission requirements, colleges |
| **Forms & downloads** | The published forms of Academic for your account type, to download |

## Questions

**What is the evaluator token in the faculty evaluation export?** A code for each student, the same for the whole term, that the evaluation system can use instead of the student number, so the answers can be checked for duplicates without naming the student. It is worked out from a secret kept by the ATLAS server, so the evaluation system and anyone else without that secret cannot turn it back into the student number. The school itself still can (an export with the student number instead of the token, for the same term, gives the other half), so the token keeps students unnamed to the evaluation system, not to the registrar's office. That is why one file never holds both, and why every export is logged with its purpose and who received it.

**Does ATLAS send the faculty evaluation list to the evaluation system?** No. You download the file and hand it to the evaluation office or load it yourself. Each export is kept under **Exports made** with its purpose, so the office can show who took the students' data and why.

**What does ATLAS check when a student asks for a seat?** These, in order:

1. The section is open, and the term's enrollment window is open today.
2. The enrollment key matches, if the section has one.
3. The student does not already hold a place in the same course this term.
4. The student has not already passed the course.
5. The student has passed every prerequisite (a final grade at or above the passing grade).
6. The subject is in the student's curriculum or offered to their program (**Only subjects of the student's curriculum or program**, on by default). A student with no program is told to ask you to set it.
7. The student stays within the unit limit for the term (enrolled, pending and waitlisted classes count).
8. The class does not clash with the student's schedule.

A free seat gives *Pending approval* (or *Enrolled* when approval is off); no seat puts the student on the waitlist if waitlists are on and not full. The rules and limits are set by an administrator under **Settings & branding → Enrollment rules**.

**A student says enrollment is closed. Can I still enroll them?** Yes. Add them yourself with **Add a student to a section**: the window, the key and *Closed* sections do not stop you.

**Why did a student move from the waitlist to *Pending approval*?** A seat freed up and they were first in line. Because requests need approval, they wait for you to approve them.

**Can students drop classes themselves?** They can withdraw a pending or waitlisted request at any time, and drop an enrolled class until the term's drop deadline. After that, you drop it for them.

**Can I copy last term's sections into the new term?** Not yet. Add each section with **Add section**.

**Why can't I delete a term, course or program?** A term with sections or with any record of it (grades on students' records, fee schedules, assessments), a course with sections or listed as another course's prerequisite, and a program with students or still named by a curriculum, a course or a fee schedule cannot be deleted: ATLAS says what still uses it. Archive the term or retire the course instead.

**Why can't I approve a grade sheet or a grade change?** Approving needs the dean's (or an administrator's) rights, and a grade change must be approved by someone other than the person who asked for it.

**How do I fix a credited subject?** Credited subjects have no **Change** button, so check the details before you choose **Credit**.

**How is the GWA worked out?** It is the average of the grades weighted by units. Credited subjects are left out.

**How does someone check a document I issued?** They scan the QR code, or open `/verify/` followed by the code printed on the document. The page shows whether the document is genuine.

**Last term's grade sheets are missing from the list.** The list shows the current term. Choose the term (or *All terms*) in **Term**. The *Waiting for approval*, *Approved* and *Returned* filters show every term.

**Which fees does free higher education cover?** Those marked **FHE** on the fee schedule: by default tuition, laboratory fees, and the miscellaneous and other school fees RA 10931 names. Which of your school's fees these are, and the eligibility rules, are to confirm against RA 10931 and the school's policy; change a line's **FHE** tick or the **Rules** when they are confirmed.

**Why does the assessment say it is out of date?** Something it was worked out from changed: the student's subjects, a new version of the fee schedule, free higher education or a scholarship. Choose **Re-assess**. The old assessment is kept.

**ATLAS says "No approved fee schedule fits".** No approved schedule covers the student's term, campus, program and year level. Make one, or ask the accountant to approve the one waiting.

**Can I change an approved fee schedule?** No: it is locked so every assessment can be traced to it. Choose **New version**; it replaces the old one once approved.

**A student paid but is still *Assessed*.** The payment is less than the rule requires (paid in full, or the down payment). What was paid on an earlier order of payment that a new one replaced still counts. The **Fees** tab shows what was paid and the balance. If an official receipt was cancelled, the payment no longer counts.

**A student paid part, then added or dropped a subject. What does the new order of payment bill?** Each fee less what was already paid for that same fee, so a council fee paid once is not billed again and tuition is not short. If the student dropped a subject and had paid more than one fee now costs, the excess goes to the fees still unpaid. When that money lies in another fund, the order says so (for example *₱200.00 for Student council fee (fund 07) was received earlier in fund 05*): the accounting office transfers it between the funds.

**ATLAS says "Free higher education is not decided for … yet".** A rule is *Not known* (usually no citizenship on the record), or the registrar has not reviewed it. Complete the **Profile**, or choose **Confirm** or **Decide…** on the **Fees** tab, re-assess, then make the order of payment. A student who is not eligible (a rule *Not met*) is decided: bill them as usual.

**Why are some grades on a posted sheet "Not posted"?** Those students were not officially enrolled when you posted. Their grades wait on the sheet; choose **Post the rest** once they are, or post them now with a reason. They never reach the transcript until posted.

**ATLAS says a student "has a hold".** An office put a hold on the student (the record says which and why). Ask the student to see that office; the office lifts it. If the document must go out anyway, give the **Reason for overriding the hold**: it is kept in the audit and printed on the document.

**Why does ATLAS ask a reason to print a transcript?** A transcript or certification is printed from the student's paid request (Document requests → **Print**). Printed from the record without one, the reason (your file copy, a request from another school…) goes to the audit and the printout's footer.

**Can I still type an O.R. number on a document request?** Only if **Record payments made outside ATLAS** is on (Academic → Settings → Enrollment workflow), with the reason; the request's order of payment is then cancelled. Otherwise the cashier receives every payment from the order of payment.

**Is the order of payment printed?** No, it is on screen: the student sees its number under **My assessment** and the cashier finds it under **Orders of payment**. **Print** on the student's page prints it plainly if someone needs paper.

**Why is there no graduation remark on a transcript?** The remark prints only from a *confirmed* graduation record. Open **Reports → Graduation**: if the record is under **Waiting for a second person**, ask the dean or another registrar to confirm it; if the student is still a candidate, record the graduation first.

**Can I type the graduation remark or the honors myself?** No. The remark is built from the graduation record in the wording under **Settings → Graduation**. You pick the honors from the school's list; picking something other than what the rules give needs a reason, kept on the record.

**Why can't I confirm a graduation or approve old records I prepared?** A second person must: the dean or another registrar. An administrator's account holds every permission, so it cannot be the second person either. For old records, matching a subject on a waiting batch makes you one of its preparers too. Graduations and old-records batches (prepared, matched, approved, rejected, reversed) are also written to the sealed audit trail, and stay in the student's **History** however many other entries follow.

**Can I import old grades from an Excel file?** Save it as CSV first (in Excel: **Save As → CSV UTF-8**). ATLAS does not read .xlsx for grades, because a spreadsheet can show a grade differently from what it stores.

**What does † or "Old record" mean beside a grade?** The grade came from the school's records before ATLAS, in an approved batch of **Old records**. It is under the term as the old record names it, counts in the GWA and the evaluation, and the transcript marks it † with a footnote.

**An old subject does not count in the evaluation.** Its code is not in today's catalog, so it was kept as the old record has it. It is on the record and the transcript, listed under other subjects in the evaluation. To make it count, credit the subject it matches, or match it under **Subjects not in the catalog** before the batch is approved.

**I do not see Basic education in the menu.** The module is off (an administrator switches it on under Admin panel → **Modules**), or your account does not have **Basic education records** (Admin panel → **Roles & permissions**).

**Can a parent or learner see the SF10 in ATLAS?** No. Basic education learners are records kept by the registrar's office; nobody signs in as them. Print the SF10 and release it as the school's procedure says.

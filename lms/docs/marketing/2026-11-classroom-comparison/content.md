# ATLAS Learn vs Google Classroom

As of 30 November 2026. Source content for the designed PDF (same as the shared doc "ATLAS Learn vs Google Classroom").

## The answer

ATLAS Learn covers Google Classroom's core loop: announcements, classwork, hand-ins, quizzes and a weighted gradebook. It is built around the school's records: classes come from the registrar, grades post to the transcript, and attendance and parent access are built in. Classroom is ahead in everyday collaboration: shared Google Docs, private comments, rubrics, copying classes, email and app notifications, and AI help.

## At a glance

Google editions: **Free** = Education Fundamentals; **Paid** = Education Plus or the Teaching and Learning add-on.

| Feature | ATLAS Learn | Google Classroom |
| --- | --- | --- |
| Creating a class | Registrar sets up sections (course, term, campus, teacher, schedule) | Teacher creates it; a class code is generated |
| Joining | Student requests a seat; checked for curriculum, prerequisites, units and clashes; approved or waitlisted | Class code, link or email invite |
| Co-teachers | No (one teacher per section) | Yes, up to 50 |
| Copy a class or reuse posts | No | Yes, copy a class and reuse posts |
| Announcements | Yes; no scheduling, comments or attachments | Yes, with scheduling, comments and attachments |
| Lessons, resources, assignments | Yes; drafts, an opening date on activities, a late-work switch | Yes; drafts and scheduling on every item |
| Topics to group classwork | No | Yes |
| Assign to selected students or groups | No (whole section) | Yes, up to 100 students; groups on Paid |
| Hand in work | Text, a file or a link | Google Docs, Drive files, links; a copy per student |
| Feedback | One feedback note; a blank score returns work for revision | Private comments, comment bank, return |
| Originality check | No | 5 assignments per class Free; unlimited Paid |
| Quizzes | Built in: 5 question types, timer, attempts, partial credit, item analysis | Through Google Forms; locked mode on managed Chromebooks only |
| Question bank, quiz import/export | No | Through Forms |
| Gradebook and weighting | Yes; weights set school-wide | Yes; weights set per class |
| Rubrics | No | Yes, plus AI-drafted rubrics |
| Grading periods, grade scales | Grade scale equivalent; no periods | Paid only |
| Grades to official records | Yes: grade sheet → dean → registrar → transcript | Export to US SIS partners, Paid |
| Attendance | Yes, per meeting, with parent alerts | No (Meet join reports only, Paid) |
| Calendar and to-do | Yes, with a private feed for Google or Outlook Calendar | Yes |
| Notifications | In-app bell only | Email and app push |
| Parents and guardians | Own sign-in; see grades, attendance, schedule, activity scores | Email summaries only; never see grades |
| AI features | None | Gemini for teachers and students, Free; AI feedback drafts Paid |
| Video meetings | Links only | Meet built in |
| Mobile | Phone-friendly web; no app | Android and iOS apps, some offline |
| Sign-in | The school's own Keycloak; one account for every ATLAS system | Google accounts |
| Hosting and data | The school's own server (AWS Singapore); data in the school's control | Google; data regions only US or Europe, Paid; no Philippine option |
| Price | Part of ATLAS | Free tier; Education Plus USD 6 per user per year |

## Where ATLAS Learn goes further

ATLAS Learn is part of the school's records system, so a class is tied to enrollment, fees and the transcript in a way Classroom is not.

- **Classes come from the registrar.** Sections (course, term, campus, teacher, room, schedule) are set up once; students request a seat, checked for the term window, curriculum, prerequisites, unit limit and schedule clashes, then approved or waitlisted.
- **Grades become official records.** Final grades go on a grade sheet the teacher submits, the dean approves and the registrar posts; the transcript prints from those records. Teachers see each student's registration status, and grades post only for officially enrolled students unless the registrar gives a reason.
- **Attendance is built in.** Present, late, absent or excused per meeting, a monthly grid and CSV export, with rates for students and absence alerts for parents.
- **Weighted grading is set school-wide.** Activity types and their weights (totalling 100%) are the same in every class.
- **Quizzes are native.** Five question types, a server-side timer, attempts with the best score counting, partial credit, item analysis and manual grading.
- **Parents sign in to their own accounts.** The registrar links a guardian to a student and chooses what that guardian sees; the student can see who is linked and when they last looked.
- **One account, one place.** The same sign-in opens Learn, Academic, People, Finance and Documents; the school runs it on its own server and keeps the data, with nightly backups and an audit log.

## Where Google Classroom goes further

Classroom is stronger in the day-to-day teacher–student loop: working in shared documents, talking about the work, and reaching people outside the app.

| Gap in ATLAS Learn | What Classroom does | CBSUA request |
| --- | --- | --- |
| Working in shared documents | Docs, Slides and Sheets attached, a copy made for each student | — |
| Conversation on work | Private comments per student, a comment bank, return with comments | — |
| Rubrics | Up to 50 criteria and 10 levels, reusable, AI-drafted | LMS-PL-16 |
| Copying a class or reusing posts | Copy the whole class or reuse single posts across classes | LMS-PL-11 |
| Organising classwork | Topics; assign to chosen students or groups | — |
| Question banks and quiz import | Through Google Forms | LMS-PL-18 |
| Scoring face-to-face work | Grades can be typed without a hand-in | LMS-PL-20 |
| Teacher-defined grade categories | Each teacher sets weights per class | LMS-PL-10 |
| Notifications outside the app | Email and phone push, due reminders | — |
| Announcements | Scheduling, class comments, attachments | — |
| Co-teachers | Up to 50 per class | — |
| Video lessons | Meet built in (recording and attendance on Paid) | — |
| AI help | Gemini for lesson plans, quizzes, rubrics and (Paid) feedback drafts | — |
| Phone apps | Android and iOS, with offline reading | — |
| Originality checks | Plagiarism report on Docs submissions | — |

Two Classroom limits matter for a state university: it has no attendance and guardians never see grades, and its paid data regions are US or Europe only.

## What to build to close the gap

Six builds would cover most of the everyday difference; three of them (rubrics, copying a class and the quiz bank) are also CBSUA requests. Effort: S = up to 3 days, M = 1–3 weeks, L = over 3 weeks.

1. **Conversation on work** (M): private comments per submission, a teacher comment bank, and an explicit return-for-revision step.
2. **Rubrics** (M, LMS-PL-16): criteria and levels on an activity, scored on the submission, reusable across classes.
3. **Copy a class to a new term** (M, LMS-PL-11): lessons, resources and activities as drafts, with a reuse-post action.
4. **Organise and target classwork** (S–M): topics, scheduled lessons and resources, and assigning to chosen students.
5. **Email notices** (M): new work, returned work and due reminders by email, using the existing bell events.
6. **Quiz bank and import** (M, LMS-PL-18): reuse questions across quizzes; import and export a simple CSV.

Later, if wanted: co-teachers, scoring without a hand-in (LMS-PL-20), teacher-set weights (LMS-PL-10), a phone app (an installable web app first), and document editing through ATLAS Documents. AI help and originality checks would need an outside service and a data-privacy review first.

## Sources (Google's own pages, opened 30 November 2026)

- Compare editions: https://edu.google.com/intl/ALL_us/workspace-for-education/editions/compare-editions/
- Pricing and licensing: https://knowledge.workspace.google.com/admin/getting-started/editions/google-workspace-for-education-pricing-and-licensing?hl=en
- Create a class: https://support.google.com/edu/classroom/answer/6020273
- Join a class: https://support.google.com/edu/classroom/answer/6020297
- Co-teachers: https://support.google.com/edu/classroom/answer/6190760
- Copy a class: https://support.google.com/edu/classroom/answer/9093680
- Announcements: https://support.google.com/edu/classroom/answer/6020270
- Assignments: https://support.google.com/edu/classroom/answer/6020265
- Student groups: https://support.google.com/edu/classroom/answer/15263790
- Turn in work: https://support.google.com/edu/classroom/answer/6020285
- Comments and comment bank: https://support.google.com/edu/classroom/answer/9093530
- Originality reports: https://support.google.com/edu/classroom/answer/9335816
- Quiz assignments and locked mode: https://support.google.com/edu/classroom/answer/9095575
- Grade categories: https://support.google.com/edu/classroom/answer/9184995
- Grading periods: https://support.google.com/edu/classroom/answer/13138449
- Rubrics: https://support.google.com/edu/classroom/answer/9335069
- SIS grade export: https://support.google.com/edu/classroom/answer/9356588
- Meet attendance reports: https://support.google.com/meet/answer/10090454
- Calendar: https://support.google.com/edu/classroom/answer/6272985
- Notifications: https://support.google.com/edu/classroom/answer/6141557
- Guardian summaries: https://support.google.com/edu/classroom/answer/6388136
- Gemini in Classroom: https://support.google.com/edu/classroom/answer/15410566
- Meet in Classroom: https://support.google.com/edu/classroom/answer/9776888
- Offline use: https://support.google.com/edu/classroom/answer/11015503
- Data regions: https://knowledge.workspace.google.com/admin/compliance/data-covered-by-data-regions?hl=en

ATLAS Learn: checked against the ATLAS code and Help guides on 30 November 2026. Google's pages disagree on a few edition gates (SIS roster sync, analytics, AI Pro pricing); the help pages are used where they differ. Prices are Google's US list prices.

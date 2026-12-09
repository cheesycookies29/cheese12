# Round 1 · Advocate (the people who use it)

**Lens:** teachers, students, the registrar, the cashier, the budget and supply officers. For each row: what the
person is really trying to get done, what ATLAS already gives them, the smallest change that solves it, and how
the guide would say it. Checked against the code on 2026-12-09.

## Advocate Position — the 47 Missing rows

**Core recommendation:** Build first what people meet every day: scoring work done in class (LMS-PL-20), copying
a class (LMS-PL-11), pasting questions (LMS-PL-18), and on the Finance side the voucher's attachments (PL-117),
the "received" stamp (PL-55) and the cashier's check reports (PL-36, PL-52). Several academic rows are already
half met by things ATLAS prints today. One remarks box on the TOR covers two rows for now.

**Key argument:** Maria teaches four sections of IT 101. Today she builds every lesson and quiz four times, and
again next semester. She types each question by hand. Recitation and lab practicals can't be scored at all, so she
keeps them in Excel and types a final % over the running %. A student who never hands in work isn't hurt by it,
because the running % leaves out work that has no score (`standing()` in `server/classroom.js`). In Finance, the
Chief Accountant ticks "supporting documents are complete" at Box C (`docsComplete`, `server/finance-cash.js:216`)
without any of those documents in the system. The cashier can't show when the papers reached her desk, and can't
list who hasn't collected a check yet. These are the moments where people give up on ATLAS and go back to paper or
Excel. The paperwork-layout rows (ACIC columns, titles) matter much less to them.

**Risks if ignored:**
- Teachers keep a second gradebook in Excel, so "Fill empty finals from running %" is wrong and the dean approves
  numbers nobody can trace.
- Box C certification stays blind, and attachments keep travelling in folders and on Messenger.
- People read a page-leave log as a lockdown (LMS-PL-14) and trust it too much.
- Accessibility: integrity options such as full screen or one question at a time hurt screen-reader and low-end
  phone users if they're switched on by default.

**Dependencies on other domains:** Architect: copying files between classes (files are tied to `sectionId`), and
whether entering old records one student at a time counts as an "import" under the storage gate. Skeptic/Guardian:
the free-text TOR remark, the page-leave log as personal data, and attachments versus COA's paper originals.

---

## Part 1 · The 15 academic rows

Each row gives: **Job** (what the person is trying to do), **Today**, **Smallest change**, **Guide**.

### LMS-PL-20 · Record face-to-face outputs · keep Missing · **S** · top of the list
- **Job:** Teachers score recitation, board work, lab practicals, presentations and paper quizzes, and they need to
  give a zero for work that never came in.
- **Today:** A score needs a hand-in (`POST /api/submissions/:id/grade`). For work nobody handed in, the assignment
  page shows only a "Not handed in (n)" list of names (`assignment.js:111`). The gradebook cells are read-only.
  The only way around it is the final-% box.
- **Smallest change:** (1) Add an activity option **Done in class (nothing to hand in)**. Students see the activity
  and their score, with no hand-in button, and it doesn't show as "to do". (2) On the activity's page, add
  **Enter scores**: one number box per student, like attendance's grid, with **Save scores**. (3) Let a missing
  hand-in be scored too, for example a 0, from the same grid. Each score is kept as a submission with no work in it
  (`byTeacher: true`), so `standing()` works unchanged.
- **Guide (teacher.md, new "Score work done in class"):** "1. Choose **New assignment** and tick **Done in class
  (nothing to hand in)**. 2. After class, open it and choose **Enter scores**. 3. Type each student's score (leave
  it blank if they were absent and will make it up) and choose **Save scores**. The running grade counts them like
  any other score. You can also use **Enter scores** to give a 0 for work that was never handed in."
- Also fix the Questions answer "The running grade counts scored work only" to say what happens to missing work.

### LMS-PL-11 · Copy a class's content into the new term · keep Missing · **M**, can start as S
- **Job:** Not having to rebuild a course every term, or for every parallel section this term. The second case is
  even more common, because a teacher with four sections of a course does each thing four times.
- **Today:** Lesson plans kept as files in **ATLAS Documents** last across terms; the teacher demo even has *Class
  materials* and a quiz bank there. **Show past terms** lists the teacher's old sections. Inside the quiz builder,
  **Duplicate** copies one question. Nothing copies lessons, resources or activities between classes.
- **Smallest change:** Add **Copy from another class** on the class page, listing the teacher's own sections from
  any term. Tick what to bring (lessons, files and links, activities and quizzes). Everything arrives
  **unpublished, with no dates**, so nothing old goes live by mistake. Student work never copies. Files are
  duplicated, because a file's access follows its section (`server/files.js:153`). Second step: **Copy to my other
  sections** on a single lesson or activity. Leave the class export/import file and date shifting for later.
- **Guide (teacher.md, "Reuse a class from an earlier term"):** "Open the new class and choose **Copy from another
  class**. Pick the class and tick what to bring. Everything comes in as a draft with no dates: set **Opens** and
  **Due**, then tick **Students can see it**. Students' work and scores are never copied."

### LMS-PL-18 · Import quiz questions (and export them) · keep Missing · **S** for paste and copy, M for a bank
- **Job:** Getting the questions already in Word or Excel into a quiz without typing each one again.
- **Today:** The builder adds one question at a time. Only results export (CSV).
- **Smallest change:** All of this can happen in the browser, because the server already checks every question
  (`validateQuestions`). (1) Add **Paste questions** in the builder. It reads the Aiken format, which teachers can
  type in Word (question line; `A.` `B.` … lines; `ANSWER: B`), plus `ANSWER: TRUE/FALSE`. The questions land in
  the builder to check before **Create quiz**, and any line that couldn't be read is named. (2) Add **Copy
  questions from another quiz** (the teacher already gets the questions from `GET /api/quizzes/:id`).
  (3) Add **Download questions** (Aiken plus a CSV for essays and short answers). GIFT and Moodle XML can come with
  LMS-PL-06. A question bank per course comes later.
- **Guide (teacher.md, Build a quiz):** "To add many questions at once, choose **Paste questions** and paste them in
  this layout: … Check them in the builder, then save. Questions ATLAS couldn't read are listed so you can fix
  them."

### LMS-PL-10 · Teachers set their own activity types · keep Missing · **M** (weights only: S–M)
- **Job:** To grade by the system in the approved syllabus. A lab course isn't weighted like a lecture course.
  Wanting their own *names* matters less to teachers than getting their *weights* right.
- **Today:** There is one school-wide list (Admin panel → **Activity types & grading**). Students see "as set by the
  school". Teachers whose syllabus differs work it out in Excel.
- **Smallest change:** Add an admin setting **Teachers may set their class's weights** (off by default). On the
  class's **Grades** tab, add **Weights for this class**: the school's types, each with a weight and an on/off, which
  must total 100%, and with any types the school marks *required* (such as the exam) kept on. The weights print on
  the grade sheet the dean approves and show on the student's Grades page. Class-made type names come later, if
  CBSUA asks (question 5). This keeps the council's conflict 3 rule: the policy decides, not each teacher alone.
- **Guide (teacher.md):** "If your school lets you, choose **Weights for this class** on **Grades**, set each type's
  weight from your syllabus (they must add up to 100%) and choose **Save**. Your dean sees them on the grade sheet."

### LMS-PL-16 · Rubrics · keep Missing · **M**
- **Job:** Scoring projects and essays the same way for everyone, and showing students how they'll be judged before
  they start.
- **Today:** Teachers paste a rubric into the instructions (20,000 characters is plenty), then type a total and
  feedback. So it's half met already, but the scoring is done by hand.
- **Smallest change:** Add a rubric (criteria × levels with points) on a **task**. The student sees it on the task
  page. In the grading window the teacher clicks one level per criterion, the total fills **Score** (which can
  still be changed), and the chosen levels go to the student with the feedback. Reuse is **Copy rubric from
  another task**. Essay questions in quizzes and a rubric bank come later. The same grid also works with
  **Enter scores** (PL-20) for presentations.
- **Guide:** "Under **Rubric**, choose **Add a criterion** … When you grade, pick a level in each row; the score adds
  itself up."

### LMS-PL-14 · Stop students leaving the exam · keep Missing as asked, **S** for the honest part
- **Job:** The teacher wants to trust an online exam score. A web page can't lock a phone, and saying it can would
  be false comfort (conflict 2).
- **Today:** There are server-side time limits, closing times, attempts and question shuffling. Answers save as the
  student goes (`PUT /api/attempts/:id`), so a signal can be sent the same way.
- **Smallest change:** Record **when the student left the quiz page and for how long** on the attempt, and show it
  in **Results** ("Left the page 3 times, 2 min 10 s in all"). Before **Start quiz**, the student reads that leaving
  is recorded and shown to the teacher; that notice is the deterrent and also the privacy notice. The log is
  **never** used to deduct points or end the attempt automatically, because a phone call, a notification or a
  low-end phone swapping apps all look the same. Also add **shuffle the choices**. Full screen, one question at a
  time, access code and school networks come later and are off by default (they hurt screen-reader and phone users).
- **Guide (teacher.md Questions):** "**Can ATLAS stop students opening other apps?** No website can. ATLAS records
  when a student leaves the quiz page and shows it in **Results**; the student is told before starting. Treat it
  as a reason to talk to the student, not as proof."

### LMS-PL-06 · Migrate the old LMS (VLP) · **Partly by other means**; don't build a converter yet · L → much less
- **Job:** Teachers don't want to lose years of quizzes and files when the school moves.
- **Today:** Files can be uploaded in bulk to **ATLAS Documents**, dropping many at once. Nothing reads VLP.
- **Smallest change:** Once PL-18 and PL-11 exist, most of the need goes away. Question banks are the part that's
  painful to retype, and if VLP is Moodle, its question export (GIFT or Moodle XML) feeds **Paste questions**.
  Files go into Documents, and lessons are re-made once and then copied every term. Build a full course converter
  only after a sample export (question 10) shows something the above can't carry.
- **Guide (teacher.md, "Bring your course from the old LMS"):** export questions there, paste here, upload files to
  Documents.

### LMS-PL-15 · Feed FTEES (faculty evaluation) · keep Missing · **S** for a file
- **Job:** The evaluation office needs to know which students evaluate which teacher, for which subject, this term.
- **Today:** The CHED enrollment list lists each student's subjects as codes, with no section and no teacher.
- **Smallest change:** Add **Class list for evaluation CSV** on Academic → Reports → Enrollment list: one row per
  student and section (student no., name, school email, course code, section, teacher, teacher's employee no.).
  Its columns can be adjusted once FTEES's format is known (question 9). Log the export, since it is personal data
  leaving ATLAS.
- **Guide (registrar.md, Run a report):** "**Class list for evaluation CSV** lists each student with each class
  and its teacher, for the faculty evaluation."

### UIS-PL-53 · TOR remarks for deficiencies · keep Missing · **S** · one box serves two rows
- **Job:** The registrar has to release a TOR while a credential is still missing, such as Form 137, and the
  receiving school must see that on the TOR.
- **Today:** ATLAS already knows the deficiency. Each student's admission requirements are ticked on **Overview**
  (`requirementsFor`), and the registrar edits that list. The print dialog asks for a reason only when printing
  without a request, and that reason goes in the footer, not in a remarks block.
- **Smallest change:** Add a **Remarks** box in the TOR's print dialog, **filled in for the registrar** with the
  requirements not yet ticked ("Lacking: Form 138 …"), which the registrar can edit or clear. It prints in a
  *Remarks* block above *Nothing follows*, and is kept in the issued document's payload so `/verify` shows the
  same text. **The same box can carry the graduation line until PL-21 exists.**
- **Guide (registrar.md, Issue a document):** "When you print a transcript, the **Remarks** box lists the
  requirements the student hasn't submitted yet. Keep, change or clear it. It prints on the transcript and shows
  on the online check."

### UIS-PL-21 · Graduation remark on the TOR · keep Missing · **S–M**
- **Job:** Graduates' TORs must say "Graduated with the degree of … on …, per BOR Resolution No. …". For a state
  university, the authority is the Board of Regents resolution, not a CHED special order. That reference should be
  a free field, and CBSUA should confirm it (question 1).
- **Today:** **Reports → Graduation** lists candidates, with their evaluation and requirements. Nothing records
  that a student graduated. For now the PL-53 remarks box is the stopgap.
- **Smallest change:** Add **Mark as graduated** on the student's record (date, degree as the program, honors,
  authority reference), offered only when the evaluation is complete, or with a reason when it isn't. The TOR
  prints the line on its own. The Graduation report gets a **Graduated** tab with CSV, which the registrar also
  needs for the list of graduates.
- **Guide:** "After the Board approves the list, open each graduate and choose **Mark as graduated** …"

### UIS-PL-42 · GWA certification · **Partly**: re-label · **S**
- **Job:** Students need proof of their GWA for scholarships (renewals every term), honors and jobs.
- **Today:** The **Certificate of Grades** already prints the term's GWA, and the **TOR** prints the cumulative
  GWA. Many scholarship offices accept the COG, so the term case is mostly met today.
- **Smallest change:** Add one more document type, **Certification of GWA** (term or all terms to date), in the
  letter style of the COE, using `gwa()`. It gets a fee row and a request option for free through
  `DOCUMENT_TYPES`. This isn't a template engine, so it fits the owner's 2026-11-29 decision the way the other
  printed documents do.
- **Guide (student.md):** "Request a **Certification of GWA** under **Request a document**; pick the term, or *All
  terms*." The registrar guide's document list adds it.

### UIS-PL-50 · Editable header and footer · keep Missing as asked; **S** for what people need
- **Job:** Most likely two things: the campus's own address and contacts on the header (UIS-PL-15), and the
  controlled-form code in the footer ("F-REG-012 Rev. 1, effective …"), which ISO-certified SUCs put on every
  form. Ask CBSUA.
- **Today:** The header is the logo, school, campus and "Office of the Registrar" (`printView`). The campus address
  is stored (`campusFields`) but never printed.
- **Smallest change:** Print the campus **address** and add **email and phone** to the campus record. Add a
  **form code** line per document type in Academic → Settings → document fees. That's no template editor. The
  verification code, the signatory and *Nothing follows* stay fixed (conflict 10).
- **Guide (admin.md Campuses; registrar.md Settings):** "The address, email and phone you give a campus print at
  the top of its documents. Under **Document fees**, **Form code** prints in each document's footer."

### UIS-PL-35 · Old records · keep Missing · bulk is **M** after the storage gate; **the most people affected**
- **Job:** Two groups. Every continuing student at go-live needs their old grades in ATLAS, or evaluation,
  prerequisites, the GWA and the TOR are all wrong. That's the X-PL-01 migration. Alumni also ask for TORs from
  records older than the system.
- **Today:** **Credit a subject**, one at a time. It's meant for other schools, so it labels the grade *credited
  from* and leaves it out of the GWA. Using it for old records here would be wrong.
- **Smallest change:** The bulk import stays behind the storage move, as the council ruled. Meanwhile, a per-student
  **Enter old records** grid (term name, code, title, units, grade, marked *from the old system*, counted in the
  GWA) would let the registrar encode an alumnus when the request arrives, which is how many registrars digitise.
  The import would later call the same checks. **Architect and Skeptic to rule** whether this counts as an
  "import" under the gate.
- **Guide:** "To put an old record in, open the student's **Grades** and choose **Enter old records** …"

### UIS-PL-33 / UIS-PL-44 · Form 137 (SF10) for the laboratory high school · keep Missing · **L** · don't build yet
- **Job:** The lab high school's registrar issues SF10 when a learner transfers or finishes.
- **Today:** Academic is tertiary only. **Met another way for now:** the admin uploads DepEd's SF10 template to
  Document circulation, and the lab school fills it in as it does today, under **Forms & downloads**.
- **Smallest change:** None until CBSUA decides whether ATLAS keeps the lab school's records (question 3).
  Otherwise ATLAS would print an SF10 from grades it doesn't keep.
- **Guide:** nothing new. The form shows under **Forms & downloads** once it's uploaded.

---

## Part 2 · The 32 FMIS rows, from the user's side

**Daily work, ranked by people × how often.**

| Rank | Rows | Who, how often | The pain | Smallest change | Size |
|---|---|---|---|---|---|
| 1 | **PL-117** attachments | Every requesting office, budget, accounting, cashier, supply; every PR/ORS/DV | Box C asks the accountant to certify "documents complete" with none in the system. Papers travel separately and get lost. | **Attachments** on the DV first, then ORS and PR, uploaded or picked from ATLAS Documents (the same file checks), shown at every box and listed on the printout. The guide says plainly that COA still needs the signed originals; these copies are for seeing, not for the audit. Required-attachment checklist later. | S (DV) → M |
| 2 | **PL-55** cashier receiving time | Cashier and accounting, every voucher | People say "Where's my check?", and offices argue over who sat on it. ARTA processing times can't be shown. | A **Received** button on the Box C queue and on **To pay**, which stamps who and when; a "Received" column and a line in the voucher's history. The full routing log (theme 7) comes later. | S |
| 3 | **PL-52, PL-53** unreleased checks | Cashier, daily (payees call) | Checks that are paid but not yet collected are only findable by opening each paid voucher. | A **Paid, not released** tab on Disbursement vouchers (paid, no Box E), with age in days, a year filter and CSV. The data already exists. | S |
| 4 | **PL-36** Report of Checks Issued | Cashier daily, accounting daily | Today the only way is Journal entries filtered to Check disbursements, which isn't the RCI. | RCI per bank account with a day/month/year picker, print and CSV. Build the ACIC on the same data (below). | S–M |
| 5 | **PL-12, PL-13** budget per office | Every office head, budget officer, weekly | "How much is left for my office?" can't be answered. | Allocations per office under an allotment; an "office balance" on the PR/ORS screen. FRA printed from it. | M |
| 6 | **PL-37, 41, 46** signatory = head of office | Everyone who prints these reports | The person retypes or hand-writes the name. | The "head of the preparer's office" rule, from the office's Head column, which already exists. | S |
| 7 | **PL-110, 111, 109** RegSPI, RSPI, IIRUSP | Supply officer, monthly (RSPI) and at disposals | Compiled by hand from item histories. | Three prints from data ATLAS already has. | S each |
| 8 | **PL-29** RFQ with no supplier | Supply/BAC, every small-value purchase | No RFQ at all yet. | RFQ to many suppliers, quotes recorded against it. Part of the RA 12009 stages. | S–M |
| 9 | **PL-04, 22, 24, 25, 26, 27, 28, 119** PPMP/APP wave | Every office once a year and at each amendment; every PR once it's linked | Planning happens outside ATLAS, and PRs aren't checked against it. | The wave, timed to the FY 2028 indicative PPMP. **On PL-27's typed APP reference:** a required free-text box is friction with no check behind it. Show the format ("APP 2027, line 34") and switch it to a pick-list the day the APP exists. | L |
| 10 | **PL-54** Monthly Report of Disbursements | Accounting, monthly | Compiled from journals. | FAR No. 4 per fund. | M |
| 11 | **PL-92, PL-94** SCNA/E, cash flows, notes | Accountant, quarterly and yearly | Done in Excel. | Few people but high stakes. Keep in the statements wave. | L |

**Paperwork layout or setup (low daily value):**
- **PL-47, 48, 49, 50** (remove ACIC columns): a layout habit. Users gain only from the ACIC *existing*, which is
  real cashier work alongside the RCI. Build it with the prescribed columns. Don't remove any without the COA
  auditor's and the bank's written agreement.
- **PL-51** (ACIC only for DBP accounts): a real, small need. A flag on each bank account (S) keeps commercial
  accounts out of the MDS reports.
- **PL-17** (monthly fields default to zero): nothing to fix today, because there are no monthly fields. Make
  "blank counts as 0" a design rule for the monthly program when it's built.
- **PL-65** (delete unused accounts): setup-time and rare. Hiding unused added accounts from pick-lists (S) gives
  users the clean list they want, and nothing is deleted.

---

## Ranking: how many people, how often

1. **LMS-PL-20** Enter scores / done in class: every teacher, every week. S.
2. **LMS-PL-11** Copy from another class: every teacher, every term and every parallel section. S–M.
3. **LMS-PL-18** Paste / copy questions: every teacher who gives quizzes, weekly. S.
4. **UIS-PL-35** Old records: every continuing student at go-live (with X-PL-01); alumni all the time. M, gated.
5. **FMIS PL-117** Voucher attachments: every office and every voucher. S → M.
6. **FMIS PL-55, PL-52/53, PL-36**: cashier and accounting, daily. S each.
7. **UIS-PL-53 (+21 stopgap)** TOR remarks: every TOR. S.
8. **LMS-PL-10** Class weights: every teacher once a term, and every student's grade. S–M.
9. **LMS-PL-14** Page-leave log: teachers giving online exams. S.
10. **UIS-PL-42, 50**, **LMS-PL-16, 15**, FMIS PL-12/13 and PL-37: medium.
11. **LMS-PL-06**, **UIS-PL-33/44**, PPMP wave, financial statements: wait on samples, decisions or their wave.

## Rows already met another way (say so in the matrix)
- **UIS-PL-42:** the COG prints the term GWA and the TOR the cumulative GWA. → **Partly**.
- **UIS-PL-33/44:** DepEd's SF10 template can go through Document circulation today. → met by the forms decision
  until the policy is decided.
- **LMS-PL-06:** most of it is met by Documents bulk upload plus PL-18 and PL-11. A converter only if a sample
  needs one. → **Partly** once PL-18 ships.
- **LMS-PL-16:** rubric text in instructions plus a typed score works today, by hand.
- **LMS-PL-11 (lesson plans part):** files in ATLAS Documents already outlive the term.
- **FMIS PL-36:** Journal entries filtered to Check disbursements with a date range is a rough RCI.

## Advocate non-negotiables
- Nothing copied or imported goes live on its own. It arrives as a draft for a person to check.
- The page-leave log is shown to the student before the exam and never deducts points by itself.
- A rubric or class weights are visible to the student before the work, not only after.
- Every new button gets a guide step written as it reads on screen, plus a whats-new line (CLAUDE.md).

*Aside (not a Missing row):* `docs/guides/admin.md` around line 776 repeats four "Configuration" rows after a
blank line, outside the table. It should be cleaned up the next time that guide is edited.

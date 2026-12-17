// The demo school's Documents, Document circulation and Chat, beyond the first few records each
// module's own demo makes (Admin panel → Demo data & backup). Each module calls its part from its own
// addDemo: server/documents.js (moreDocumentsDemo), server/forms.js (moreFormsDemo) and
// server/chat.js (moreChatDemo). Every record is demo: true (or, for a catalog form the demo fills,
// kept in demoFill), so each module's removeDemo takes it away and leaves the school's own alone.
//
// The story is the same school as the rest of the demo: the offices' own people keep their files in
// My files, share them with the colleagues who need them, receive papers from outside through upload
// links, and leave an old draft or two in the trash. Students reach only what is theirs, what a teacher
// or classmate shared with them, and the folders meant for everyone; parents and job applicants do not
// use Documents. Files are generated (server/demo.js demoPdf and demoDocx, or plain text), small, and
// stored as every upload is (encrypted blobs). Dates count back from the server's today.

const DAY = 86400000;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// ----- Documents -----
// kit: what server/documents.js addDemo has at hand (its helpers, already bound to its store).
export function moreDocumentsDemo(kit) {
  const { D, clock, pdf, docx, folder, file, grant, link, personalRoot, addVersion, checkFile, families, atlas, by } = kit;
  const t0 = clock();
  const at = (days, hours = 0) => new Date(t0 - days * DAY - hours * 3600000).toISOString();
  const dayName = (days) => {
    const d = new Date(t0 - days * DAY);
    return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  };
  const monthName = (back = 0) => {
    const d = new Date(t0);
    d.setDate(1);
    d.setMonth(d.getMonth() - back);
    return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  };
  const year = new Date(t0).getFullYear();
  const admin = D.users.find((u) => u.role === 'admin' && u.status === 'active' && !u.demo) || D.users.find((u) => u.role === 'admin' && u.status === 'active');
  const P = {
    admin, registrar: by('registrar.demo'), dean: by('dean.demo'), maria: by('teacher.demo'), juan: by('jdelacruz.demo'), carlo: by('student.demo'),
    cashier: by('cashier.demo'), accountant: by('accountant.demo'), budget: by('budget.demo'), supply: by('supply.demo'), head: by('head.demo'),
    hr: by('hr.demo'), payroll: by('payroll.demo'), staff: by('staff.demo'), bea: by('bea.demo'),
  };
  const csv = (rows) => Buffer.from(`${rows.map((r) => r.join(',')).join('\n')}\n`);
  const txt = (s) => Buffer.from(`${s}\n`);
  const made = [];

  // A document's dates and its first entries moved back to when it was made.
  const redate = (d, days, hours = 0) => {
    if (!d) return d;
    d.createdAt = d.updatedAt = at(days, hours);
    d.versions.forEach((v) => (v.at = at(days, hours)));
    for (const e of D.docEvents) if (e.docId === d.id) e.at = at(days, hours);
    return d;
  };
  const doc = (f, owner, name, buf, fields = {}, days = 0, hours = 0) => {
    if (!f || !owner) return null;
    const d = redate(file(f, owner, name, buf, fields), days, hours);
    if (d) made.push(d);
    return d;
  };
  const sub = (owner, name, parent, acl = [], days = 30) => {
    if (!owner) return null;
    const f = folder(name, owner, parent?.id || null, acl);
    f.createdAt = at(days);
    D.docEvents.push({ at: at(days), action: 'folder-create', docId: null, folderId: f.id, linkId: null, by: owner.id, ip: '', note: '' });
    return f;
  };
  const mine = (owner) => (owner ? { id: personalRoot(owner).id, name: 'My files' } : null);
  const ev = (d, action, who, days, note = '', hours = 0) => {
    if (d && who) D.docEvents.push({ at: at(days, hours), action, docId: d.id, folderId: null, linkId: null, by: who.id || who, ip: '', note });
  };
  // A later version, made `days` ago (the same kind of file as the first).
  const version = (d, who, name, buf, note, days) => {
    if (!d || !who) return;
    const c = checkFile(buf, name, families);
    if (!c.ok) return;
    addVersion(d, buf, c, who.id, note);
    d.versions.at(-1).at = at(days);
    d.updatedAt = at(days);
    ev(d, 'version', who, days, `Version ${d.currentVersion}: ${c.name}`);
  };
  // Shared with named people (each grant dated, as the share was made).
  const share = (d, who, people, level = 'view', days = 3, extra = {}) => {
    if (!d || !who) return;
    const list = people.filter(Boolean);
    d.acl = [...(d.acl || []), ...list.map((p) => grant('user', p.id, level, { by: who.id, at: at(days), ...extra }))];
    ev(d, 'access', who, days, list.map((p) => `${p.name}: ${level}`).join('; '));
  };
  const trash = (d, who, days) => {
    if (!d || !who) return;
    d.trashedAt = at(days);
    d.trashedBy = who.id;
    ev(d, 'trash', who, days);
  };
  const checkout = (d, who, hoursAgo) => {
    if (!d || !who) return;
    d.checkout = { userId: who.id, at: at(0, hoursAgo), until: new Date(t0 + 48 * 3600000).toISOString() };
    ev(d, 'checkout', who, 0, '', hoursAgo);
  };
  const lastLink = () => D.docLinks.at(-1);
  // An upload link on a folder, and what came in through it (not reviewed yet unless said).
  const uploadLink = (f, owner, note, { days = 10, expires = 20 } = {}) => {
    if (!f || !owner) return null;
    link({ kind: 'folder', id: f.id }, owner, 'upload', { note, createdAt: at(days), expiresAt: new Date(t0 + expires * DAY).toISOString(), lastAccessAt: null });
    const l = lastLink();
    D.docEvents.push({ at: at(days), action: 'link', docId: null, folderId: f.id, linkId: l.id, by: owner.id, ip: '', note: `Upload only, until ${l.expiresAt.slice(0, 10)}` });
    return l;
  };
  const received = (f, owner, l, name, buf, sender, message, days, hours = 0, { reviewed = false } = {}) => {
    if (!f || !owner || !l) return null;
    const d = doc(f, owner, name, buf, { source: 'link-upload', reviewed, sender, description: message }, days, hours);
    if (!d) return null;
    d.versions[0].by = `link:${l.id}`;
    d.versions[0].note = `Sent through a link by ${sender.name}`;
    for (const e of D.docEvents) if (e.docId === d.id && e.action === 'upload') Object.assign(e, { by: `link:${l.id}`, linkId: l.id, note: `${d.versions[0].name} into ${f.name} through link …${l.hint}, from ${sender.name}` });
    l.uploads = (l.uploads || 0) + 1;
    l.opens = (l.opens || 0) + 1;
    if (!l.lastAccessAt || l.lastAccessAt < at(days, hours)) l.lastAccessAt = at(days, hours);
    if (!reviewed) D.docNotices.push({ id: kit.uuid(), userId: owner.id, at: at(days, hours), title: `A file arrived in ${f.name}`, body: `${d.versions[0].name} from ${sender.name}. Review it before sharing it further.`, link: `#/doc/${d.id}`, readAt: null, demo: true });
    else ev(d, 'change', owner, Math.max(0, days - 1), 'reviewed');
    return d;
  };
  const downloadLink = (d, owner, note, { days = 5, expires = 9, mode = 'download', downloads = 0, opens = 0, password = false } = {}) => {
    if (!d || !owner) return null;
    link({ kind: 'document', id: d.id }, owner, mode, { note, createdAt: at(days), expiresAt: new Date(t0 + expires * DAY).toISOString(), downloads, opens, views: mode === 'view' ? opens : 0, lastAccessAt: opens ? at(Math.max(0, days - 2)) : null, ...(password ? { passwordHash: kit.hashLinkPassword(kit.uuid()) } : {}) });
    ev(d, 'link', owner, days, `${mode === 'view' ? 'View only' : 'View and download'}, until ${lastLink().expiresAt.slice(0, 10)}${password ? ', with a password' : ''}`);
    return lastLink();
  };
  const STAFF_ROLES = ['admin', 'registrar', 'dean', 'teacher', 'hr', 'payroll', 'staff', 'accountant', 'budget', 'cashier', 'supply', 'approver'];
  const FINANCE = ['accountant', 'budget', 'cashier', 'supply', 'approver', 'payroll'];

  // ----- School folders: the offices' shared folders (staff only, except the library's) -----
  const memos = sub(P.head, 'Memoranda and office orders', null, STAFF_ROLES.map((r) => grant('role', r, 'view', { by: P.head?.id, at: at(120) })), 120);
  const memoA = doc(memos, P.head, `Memorandum No. 41, s. ${year} - Christmas break schedule.pdf`, pdf(`Memorandum No. 41, s. ${year}`, ['To: all offices and colleges', 'Subject: Christmas break schedule', `Offices close from 24 December to 1 January; classes resume on the first Monday of January.`, 'A skeleton staff keeps the cashier and the registrar open on 29 and 30 December, 8 AM to 12 noon.']), { classification: 'internal', status: 'final', tags: ['memo', 'schedule'] }, 6);
  doc(memos, P.head, `Office Order No. 17, s. ${year} - Year-end inventory of property.pdf`, pdf(`Office Order No. 17, s. ${year}`, ['The Inventory Committee counts the property and supplies of every office before the year ends.', 'Chair: the Supply Officer. Members: one person from each office.', 'Report to the Office of the President within ten working days after the count.']), { classification: 'internal', status: 'final', tags: ['office order', 'property'] }, 15);
  doc(memos, P.head, `Memorandum No. 38, s. ${year} - Flag ceremony and assemblies.pdf`, pdf(`Memorandum No. 38, s. ${year}`, ['Flag ceremony every Monday at 7:30 AM at the quadrangle.', 'Offices open after the ceremony; frontline offices keep one person at the counter.']), { classification: 'internal', status: 'final', tags: ['memo'] }, 40);
  if (memoA) ev(memoA, 'view', P.hr, 5), ev(memoA, 'download', P.registrar, 4, 'Version 1');

  const finance = sub(P.accountant, 'Finance office', null, [
    ...FINANCE.map((r) => grant('role', r, r === 'accountant' ? 'manage' : 'edit', { by: P.accountant?.id, at: at(200) })),
    grant('role', 'dean', 'view', { by: P.accountant?.id, at: at(200) }),
  ], 200);
  doc(finance, P.accountant, 'Disbursement procedure.pdf', pdf('Disbursement procedure', ['1. The requesting office prepares the disbursement voucher with its supporting papers.', '2. Budget certifies the allotment (ORS/BURS); Accounting checks the papers and the account codes.', '3. The head of office approves; the cashier pays by check or ADA and records it.', 'Vouchers held longer than three working days by an office are reported on the Finance dashboard.']), { classification: 'internal', status: 'final', tags: ['procedure', 'disbursement'] }, 160);
  doc(finance, P.accountant, 'Signatories and their alternates.csv', csv([['Document', 'Signs', 'Alternate'], ['Disbursement voucher, box A', 'Head of the requesting office', 'Officer in charge'], ['Disbursement voucher, box C', 'Teresita Lopez (Accountant)', 'Benjamin Soriano'], ['ORS / BURS', 'Ramil Ortega (Budget)', 'Teresita Lopez'], ['Check', 'Dr. Alicia Bautista (President)', 'Mr. Ronaldo Pascual']]), { classification: 'internal', status: 'final', tags: ['signatories'] }, 90);
  const closing = sub(P.accountant, `Year-end closing ${year}`, finance, [], 25);
  const calendar = doc(closing, P.accountant, `Year-end closing calendar ${year}.docx`, docx([`Year-end closing calendar, ${year}`, 'Last day to submit vouchers for this year: 19 December', 'Cut-off of collections: 29 December, 12 noon', 'Bank reconciliation of December: within the first week of January', 'Financial statements to the head: 15 January']), { status: 'draft', tags: ['year-end', 'calendar'] }, 25);
  version(calendar, P.accountant, `Year-end closing calendar ${year}.docx`, docx([`Year-end closing calendar, ${year}`, 'Last day to submit vouchers for this year: 19 December', 'Cut-off of collections: 29 December, 12 noon (the cashier stays open until 12 noon on the 29th and 30th)', 'Bank reconciliation of December: within the first week of January', 'Financial statements to the head: 15 January']), 'Cashier\'s skeleton days added', 4);
  checkout(calendar, P.accountant, 2);
  doc(closing, P.budget, 'Unobligated allotments by office.csv', csv([['Office', 'Allotment', 'Obligated', 'Unobligated'], ['Office of the President', '1,200,000.00', '1,104,350.00', '95,650.00'], ['Office of the Registrar', '450,000.00', '431,920.00', '18,080.00'], ['College of Computing Studies', '980,000.00', '911,400.00', '68,600.00'], ['Library', '380,000.00', '377,215.00', '2,785.00']]), { classification: 'confidential', tags: ['year-end', 'budget'] }, 3);

  const hrFolder = sub(P.hr, 'Human Resources', null, [grant('department', 'Human Resources', 'edit', { by: P.hr?.id, at: at(300) }), grant('role', 'payroll', 'view', { by: P.hr?.id, at: at(300) })], 300);
  doc(hrFolder, P.hr, `Recruitment calendar ${year + 1}.csv`, csv([['Month', 'Openings to publish', 'Board meets'], ['January', 'Instructor I (2), Administrative Aide', 'Last week'], ['March', 'Librarian II', 'Second week'], ['May', 'Instructor I (3) for the new semester', 'Last week']]), { tags: ['recruitment'] }, 12);
  doc(hrFolder, P.hr, 'Orientation kit for new employees.pdf', pdf('Orientation kit for new employees', ['Your first week: ID, biometrics, payroll account, ATLAS sign-in.', 'Read the Code of Conduct and the Data privacy notice.', 'Your supervisor sets your IPCR targets within 30 days.']), { classification: 'internal', status: 'final', tags: ['orientation'] }, 70);
  const cases = sub(P.hr, 'Administrative case 2026-03', hrFolder, [], 95);
  if (cases) {
    cases.legalHold = true;
    D.docEvents.push({ at: at(60), action: 'hold', docId: null, folderId: cases.id, linkId: null, by: admin?.id || null, ip: '', note: '' });
  }
  const held = doc(cases, P.hr, 'Complaint and answer.pdf', pdf('Administrative case 2026-03', ['Complaint received and docketed.', 'The respondent filed an answer within the period given.', 'Kept on legal hold while the case is open.']), { classification: 'restricted', status: 'final', tags: ['case'] }, 95);
  if (held) (held.legalHold = true), ev(held, 'hold', admin, 60);

  const council = sub(P.dean, 'Academic Council', null, [grant('role', 'dean', 'manage', { by: P.dean?.id, at: at(180) }), grant('role', 'registrar', 'edit', { by: P.dean?.id, at: at(180) }), grant('role', 'teacher', 'view', { by: P.dean?.id, at: at(180) })], 180);
  doc(council, P.registrar, `Academic calendar ${year}-${year + 1}.pdf`, pdf(`Academic calendar ${year}-${year + 1}`, ['1st Semester: August to December; final examinations in the second week of December.', '2nd Semester: January to May; enrollment in the first week of January.', 'Midyear term: June and July.']), { classification: 'internal', status: 'final', tags: ['calendar'] }, 150);
  const minutes = doc(council, P.dean, 'Curriculum review minutes.docx', docx(['Academic Council: curriculum review', 'Present: the deans, the registrar, the program chairs', 'Agreed: IT 210 Web Systems moves to the second year', 'To do: the registrar updates the prospectus for the incoming first years']), { status: 'final', tags: ['curriculum', 'minutes'] }, 20);
  version(minutes, P.registrar, 'Curriculum review minutes.docx', docx(['Academic Council: curriculum review', 'Present: the deans, the registrar, the program chairs', 'Agreed: IT 210 Web Systems moves to the second year, starting with the incoming first years', 'Done: the prospectus is updated (see the registrar\'s note)']), 'Registrar\'s note on the prospectus', 9);

  const library = sub(P.staff, 'Library resources', null, [grant('everyone', '*', 'view', { by: P.staff?.id, at: at(240) }), grant('department', 'Library', 'edit', { by: P.staff?.id, at: at(240) })], 240);
  doc(library, P.staff, 'E-resources and how to sign in.pdf', pdf('Library e-resources', ['Journals and e-books are open on the campus network.', 'Off campus: ask the library for your e-resources account.', 'Cite what you use: the library has a citation guide at the counter.']), { classification: 'public', status: 'final', tags: ['library', 'research'] }, 200);
  doc(library, P.staff, 'Library hours, 2nd semester.pdf', pdf('Library hours', ['Monday to Friday, 7:30 AM to 6:00 PM', 'Saturday, 8:00 AM to 12 noon', 'Closed on holidays and during the Christmas break']), { classification: 'public', status: 'final', tags: ['library'] }, 30);

  // ----- Each person's own files, what they share, receive and throw away -----
  // Administrator (what came through the upload link is reviewed already: the administrator's home lists System work only)
  const adminRoot = mine(P.admin);
  const rollout = doc(adminRoot, P.admin, 'ATLAS rollout checklist.docx', docx(['ATLAS rollout checklist', 'Accounts: every office head signed in at least once', 'Documents: each office has its school folder', 'Chat: class chats on for the 2nd semester', 'Backups: daily, kept 7 days, copied to the second disk']), { tags: ['ATLAS', 'checklist'] }, 21);
  version(rollout, P.admin, 'ATLAS rollout checklist.docx', docx(['ATLAS rollout checklist', 'Accounts: every office head signed in at least once (done)', 'Documents: each office has its school folder (done)', 'Chat: class chats on for the 2nd semester', 'Backups: daily, kept 7 days, copied to the second disk']), 'Two items done', 2);
  doc(adminRoot, P.admin, 'Accounts to review before the 2nd semester.csv', csv([['Account', 'Why', 'Action'], ['Former part-time instructor', 'Contract ended', 'Turn off'], ['Shared front-desk account', 'Shared password', 'Give each person their own'], ['Library assistant', 'New', 'Add to Library']]), { classification: 'confidential', tags: ['accounts'] }, 8);
  const board = sub(P.admin, 'Board meeting papers', adminRoot, [], 45);
  doc(board, P.admin, `Board meeting agenda, ${monthName(0)}.pdf`, pdf(`Board meeting agenda, ${monthName(0)}`, ['1. Minutes of the last meeting', '2. Report of the President', '3. Budget for next year', '4. Other matters']), { tags: ['board'] }, 9);
  const prevMinutes = doc(board, P.admin, `Minutes of the board meeting, ${monthName(1)}.pdf`, pdf(`Minutes of the board meeting, ${monthName(1)}`, ['Draft for the secretary\'s review.']), { tags: ['board', 'minutes'], status: 'draft' }, 40);
  version(prevMinutes, P.admin, `Minutes of the board meeting, ${monthName(1)}.pdf`, pdf(`Minutes of the board meeting, ${monthName(1)}`, ['Approved as corrected.', 'Resolution: the school adopts ATLAS for records, documents and finance.']), 'As approved', 30);
  if (prevMinutes) prevMinutes.status = 'final';
  const inspections = sub(P.admin, 'Inspection certificates (received)', adminRoot, [], 14);
  const inspLink = uploadLink(inspections, P.admin, 'Send the certificates from the building inspection.', { days: 14, expires: 16 });
  received(inspections, P.admin, inspLink, 'Fire safety inspection certificate.pdf', pdf('Fire safety inspection certificate', ['Main Campus: academic building, library and gymnasium', 'Inspected and found compliant. Valid for one year.']), { name: 'Engr. Ramon Dizon', email: 'ramon.dizon@example.com' }, 'The certificate from last week\'s inspection of the Main Campus buildings.', 1, 5, { reviewed: true });
  received(inspections, P.admin, inspLink, 'Electrical inspection report.pdf', pdf('Electrical inspection report', ['Panel boards labelled; two outlets in Lab 2 to be replaced.']), { name: 'Engr. Ramon Dizon', email: 'ramon.dizon@example.com' }, 'As asked, the electrical report too.', 6, 0, { reviewed: true });
  const map = doc(memos, P.admin, 'Campus map and directory.pdf', pdf('Campus map and directory', ['Administration building: President, Registrar, Cashier, Accounting', 'Academic building: colleges and laboratories', 'Library and the gymnasium beside the quadrangle']), { classification: 'public', status: 'final', tags: ['map'] }, 50);
  downloadLink(map, P.admin, 'For the visiting accreditors', { days: 4, expires: 26, mode: 'view', opens: 6 });
  trash(doc(adminRoot, P.admin, 'Old network diagram.txt', txt('Network diagram (old)\n\nCore switch in the server room; Lab 1 and Lab 2 on their own network.')), P.admin, 3);

  // Registrar
  const regRoot = mine(P.registrar);
  const program = doc(regRoot, P.registrar, 'Graduation program draft.docx', docx(['Commencement exercises: program (draft)', 'Processional', 'Invocation and national anthem', 'Presentation of candidates: the deans', 'Conferment of degrees: the President']), { tags: ['graduation'] }, 30);
  version(program, P.registrar, 'Graduation program draft.docx', docx(['Commencement exercises: program (draft 2)', 'Processional', 'Invocation and national anthem', 'Welcome remarks', 'Presentation of candidates: the deans', 'Conferment of degrees: the President']), 'Welcome remarks added', 12);
  version(program, P.registrar, 'Graduation program draft.docx', docx(['Commencement exercises: program (draft 3)', 'Processional', 'Invocation and national anthem', 'Welcome remarks', 'Presentation of candidates: the deans', 'Conferment of degrees: the President', 'Recessional']), 'Recessional added', 1);
  checkout(program, P.registrar, 5);
  share(program, P.registrar, [P.dean, P.head], 'edit', 11);
  doc(regRoot, P.registrar, 'To do this week.txt', txt(`To do this week\n\n- Release the TORs asked for before ${dayName(10)}\n- Check the grade sheets still waiting for the dean\n- Prospectus for the incoming first years`), {}, 2);
  const torLog = sub(P.registrar, 'Transcript requests', regRoot, [], 60);
  doc(torLog, P.registrar, `TOR release log, ${monthName(0)}.csv`, csv([['Date', 'Student no.', 'Copies', 'Released to'], [dayName(9), '2023-00418', '2', 'The student'], [dayName(6), '2022-00102', '1', 'Authorized representative'], [dayName(2), '2023-00377', '3', 'The student']]), { classification: 'confidential', tags: ['TOR'] }, 2);
  trash(doc(regRoot, P.registrar, 'Enrollment checklist (old copy).txt', txt('Enrollment checklist (old)\n\n1. Form 138\n2. Good moral certificate'), {}, 90), P.registrar, 5);
  const privacy = D.documents.find((d) => d.demo && d.title === 'Data privacy notice');
  downloadLink(privacy, P.registrar, 'For the parents\' orientation', { days: 30, expires: -6, downloads: 14, opens: 18 });

  // Dean
  const deanRoot = mine(P.dean);
  const loading = doc(deanRoot, P.dean, 'Faculty loading, 2nd semester.csv', csv([['Faculty', 'Subjects', 'Units'], ['Maria Santos', 'IT 201 A, IT 210 A, IT 101 S1', '18'], ['Juan Dela Cruz', 'IT 201 B, IT 202 A, GE 102 A', '18'], ['Paulo Sison', 'IT 101 C, IT 201 C, CS 201 B', '18']]), { classification: 'confidential', tags: ['loading'] }, 7);
  share(loading, P.dean, [P.registrar], 'view', 6);
  doc(deanRoot, P.dean, 'Accreditation self-survey (draft).docx', docx(['Accreditation self-survey: College of Computing Studies', 'Area 1: vision, mission, goals and objectives', 'Area 2: faculty', 'Area 3: curriculum and instruction', 'Evidence to gather: see the folder from the industry partners']), { tags: ['accreditation'] }, 16);
  const partners = sub(P.dean, 'From industry partners (received)', deanRoot, [], 20);
  const partnerLink = uploadLink(partners, P.dean, 'Send the signed MOA and the OJT evaluation forms.', { days: 20, expires: 10 });
  received(partners, P.dean, partnerLink, 'Signed MOA - Bicol Software Cooperative.pdf', pdf('Memorandum of agreement (signed)', ['On-the-job training of BSIT students, 240 hours, every 2nd semester.', 'Signed by both parties.']), { name: 'Marites Obien', email: 'marites.obien@example.com' }, 'The signed MOA, as promised. The originals follow by courier.', 2, 3);
  received(partners, P.dean, partnerLink, 'OJT evaluation forms (3 students).pdf', pdf('OJT evaluation forms', ['Three trainees rated: all satisfactory or better.']), { name: 'Marites Obien', email: 'marites.obien@example.com' }, '', 0, 6);
  trash(doc(deanRoot, P.dean, 'Faculty loading, 1st semester (old).csv', csv([['Faculty', 'Units'], ['Maria Santos', '21']]), { classification: 'confidential' }, 140), P.dean, 7);
  const brochure = doc(deanRoot, P.dean, 'BSIT program brochure.pdf', pdf('BS Information Technology', ['Four years; on-the-job training in the 4th year.', 'Laboratories: two computer laboratories and an open lab.']), { classification: 'public', status: 'final', tags: ['BSIT'] }, 35);
  downloadLink(brochure, P.dean, 'For the senior high school career fair', { days: 8, expires: 22, downloads: 9, opens: 11 });

  // Teacher (Maria Santos): a guest speaker sends her slides; an old quiz goes to the trash.
  const mariaRoot = mine(P.maria);
  const guest = sub(P.maria, 'Guest lecture (received)', mariaRoot, [], 9);
  const guestLink = uploadLink(guest, P.maria, 'For the guest speaker\'s slides and handout.', { days: 9, expires: 5 });
  received(guest, P.maria, guestLink, 'Cybersecurity talk - slides.pdf', pdf('Staying safe online: a talk for IT 201', ['Passwords and passphrases', 'Phishing: how to spot it', 'Two-factor sign-in']), { name: 'Jerome Abella', email: 'jerome.abella@example.com' }, 'Here are my slides for Thursday. Thank you for inviting me!', 1, 2);
  const grades = doc(mariaRoot, P.maria, 'IT 201 A grades summary.csv', csv([['Student no.', 'Name', 'Midterm', 'Final'], ...D.enrollments.filter((e) => e.status === 'enrolled' && e.sectionId === D.sections.find((s) => s.teacherId === P.maria?.id && D.enrollments.some((x) => x.sectionId === s.id && x.studentId === P.carlo?.id && x.status === 'enrolled'))?.id).slice(0, 5).map((e, i) => { const s = D.users.find((u) => u.id === e.studentId); return [s?.studentNo || '', s?.name || '', String(84 + (i % 3) * 3), String(86 + (i % 4) * 2)]; })]), { classification: 'confidential', tags: ['IT 201', 'grades'] }, 3);
  share(grades, P.maria, [P.registrar, P.dean], 'view', 2, { download: true });
  trash(doc(mariaRoot, P.maria, 'Quiz 2 draft (old).txt', txt('Quiz 2 (draft)\n\n1. What is a class?\n2. What is an object?'), { classification: 'confidential' }, 50), P.maria, 4);

  // Student (Carlo Reyes): a classmate shares their group work; an old copy of his notes in the trash.
  const carloRoot = mine(P.carlo);
  if (P.bea) {
    const beaRoot = mine(P.bea);
    const group = doc(beaRoot, P.bea, 'IT 201 lab 3 - group work.docx', docx(['IT 201 lab 3: group work', 'Members: Bea, Carlo, Paolo', 'Task: a class for a bank account with deposit and withdraw', 'Carlo: write the tests; Bea: the class; Paolo: the report']), { tags: ['IT 201', 'group work'] }, 4);
    share(group, P.bea, [P.carlo], 'edit', 4);
  }
  doc(carloRoot, P.carlo, 'Reviewer for the IT 201 quiz.txt', txt('IT 201 reviewer\n\nA class is a blueprint; an object is one thing made from it.\nA list keeps items in order.'), {}, 6);
  trash(doc(carloRoot, P.carlo, 'Notes IT 101 (old copy).txt', txt('IT 101 notes (old copy)'), {}, 120), P.carlo, 2);

  // Cashier
  const cashRoot = mine(P.cashier);
  doc(cashRoot, P.cashier, `Collections summary, ${dayName(1)}.csv`, csv([['Fund', 'Receipts', 'Amount'], ['01 Regular', '42', '61,850.00'], ['05 Internally generated', '17', '18,400.00'], ['Total', '59', '80,250.00']]), { classification: 'confidential', tags: ['collections'] }, 1);
  doc(cashRoot, P.cashier, 'Official receipt booklets on hand.csv', csv([['Booklet', 'Receipts', 'Used', 'Left'], ['OR 0451001-0451050', '50', '37', '13'], ['OR 0451051-0451100', '50', '0', '50']]), { tags: ['receipts'] }, 9);
  const deposits = sub(P.cashier, 'Proof of payment (received)', cashRoot, [], 18);
  const depLink = uploadLink(deposits, P.cashier, 'For sponsors and agencies paying by bank deposit: send the deposit slip here.', { days: 18, expires: 12 });
  received(deposits, P.cashier, depLink, 'Deposit slip - scholarship grant.pdf', pdf('Bank deposit slip', ['Account: the school\'s collection account', 'Amount: 45,000.00', 'For: tuition of 3 scholars, 2nd semester']), { name: 'Sorsogon Agri Cooperative', email: 'scholarships@example.org' }, 'Payment for our three scholars. Please send the official receipt by e-mail.', 0, 4);
  received(deposits, P.cashier, depLink, 'Deposit slip - LGU scholars.pdf', pdf('Bank deposit slip', ['Amount: 30,000.00', 'For: tuition of 2 scholars']), { name: 'Municipal Scholarship Office', email: 'scholars.office@example.gov.ph' }, '', 8, 0, { reviewed: true });
  trash(doc(cashRoot, P.cashier, 'Collections summary (duplicate).csv', csv([['Fund', 'Amount'], ['01', '61,850.00']]), {}, 2), P.cashier, 1);

  // Accountant
  const acctRoot = mine(P.accountant);
  doc(acctRoot, P.accountant, `Bank reconciliation, ${monthName(1)}.csv`, csv([['', 'Amount'], ['Balance per bank', '2,418,330.50'], ['Add: deposits in transit', '80,250.00'], ['Less: outstanding checks', '126,900.00'], ['Adjusted balance', '2,371,680.50']]), { classification: 'confidential', tags: ['bank'] }, 10);
  doc(acctRoot, P.accountant, 'Liquidation checklist.docx', docx(['Liquidation checklist', 'Liquidation report signed by the claimant', 'Official receipts or reimbursement expense receipt', 'Certificate of travel completed and itinerary (travel)', 'Refund of the unspent balance, with its official receipt']), { status: 'final', tags: ['liquidation'] }, 55);
  const bills = sub(P.accountant, 'Supplier billings (received)', acctRoot, [], 30);
  const billLink = uploadLink(bills, P.accountant, 'Suppliers: send your billing statements and invoices here.', { days: 30, expires: 30 });
  received(bills, P.accountant, billLink, 'Statement of account - Naga Office Supplies.pdf', pdf('Statement of account', ['Bond paper, toner and folders delivered', 'Amount due: 38,640.00']), { name: 'Naga Office Supplies', email: 'billing@example.com' }, 'Our billing for the November delivery.', 1, 1);
  received(bills, P.accountant, billLink, 'Invoice - Pili Computer Center.pdf', pdf('Sales invoice', ['2 units laser printer', 'Amount: 27,500.00']), { name: 'Pili Computer Center', email: 'accounts@example.com' }, '', 3, 0);
  share(calendar, P.accountant, [P.cashier, P.budget, P.payroll, P.head], 'view', 4);
  trash(doc(acctRoot, P.accountant, 'Bank reconciliation draft (wrong month).csv', csv([['Balance per bank', '0.00']]), {}, 6), P.accountant, 6);

  // Budget
  const budRoot = mine(P.budget);
  const call = doc(budRoot, P.budget, `Budget call ${year + 1} - notes.docx`, docx([`Budget call for ${year + 1}`, 'Offices send their proposals by the end of January.', 'Ceilings: same as this year plus the new laboratory.', 'Hearing: the second week of February.']), { tags: ['budget call'] }, 14);
  share(call, P.budget, [P.head, P.accountant], 'view', 13);
  doc(budRoot, P.budget, 'Allotment releases this year.csv', csv([['Release', 'Date', 'Amount'], ['First', 'January', '8,500,000.00'], ['Second', 'April', '6,200,000.00'], ['Third', 'August', '4,900,000.00']]), { tags: ['allotment'] }, 40);
  const proposals = sub(P.budget, 'Campus budget proposals (received)', budRoot, [], 12);
  const propLink = uploadLink(proposals, P.budget, 'For the campus administrators: your budget proposals for next year.', { days: 12, expires: 40 });
  received(proposals, P.budget, propLink, 'Budget proposal - Sipocot Campus.pdf', pdf(`Budget proposal ${year + 1}: Sipocot Campus`, ['Personnel services: as this year', 'Maintenance: 640,000.00', 'Capital outlay: one computer laboratory, 1,450,000.00']), { name: 'Campus Administrator, Sipocot', email: 'sipocot.admin@example.com' }, 'Our proposal for next year, with the laboratory as our first priority.', 2, 2);
  trash(doc(budRoot, P.budget, 'Budget call notes (first try).txt', txt('Budget call notes, first try')), P.budget, 2);

  // Supply
  const supRoot = mine(P.supply);
  doc(supRoot, P.supply, `Inventory count sheet, ${monthName(0)}.csv`, csv([['Item', 'Unit', 'On record', 'Counted'], ['Bond paper, A4', 'ream', '120', '118'], ['Toner, laser printer', 'cartridge', '14', '14'], ['Folder, long', 'box', '22', '21']]), { tags: ['inventory'] }, 2);
  doc(supRoot, P.supply, 'Delivery schedule.txt', txt(`Deliveries expected\n\n${dayName(-2)}: bond paper and folders (Naga Office Supplies)\n${dayName(-6)}: two printers (Pili Computer Center)`), {}, 5);
  const quotes = sub(P.supply, 'Quotations (received)', supRoot, [], 11);
  const quoteLink = uploadLink(quotes, P.supply, 'For suppliers answering our request for quotation.', { days: 11, expires: 3 });
  received(quotes, P.supply, quoteLink, 'Quotation - Bicol Office Depot.pdf', pdf('Quotation', ['Bond paper A4: 235.00 a ream', 'Folder, long: 310.00 a box', 'Delivery within 7 days']), { name: 'Bicol Office Depot', email: 'sales@example.com' }, 'Our quotation for your RFQ. Prices good for 30 days.', 1, 3);
  received(quotes, P.supply, quoteLink, 'Quotation - Naga Office Supplies.pdf', pdf('Quotation', ['Bond paper A4: 228.00 a ream', 'Folder, long: 325.00 a box']), { name: 'Naga Office Supplies', email: 'sales@example.com' }, '', 2, 0);
  trash(doc(supRoot, P.supply, 'Inventory count sheet (blank).csv', csv([['Item', 'Unit', 'On record', 'Counted']])), P.supply, 3);

  // Head of office (the President)
  const headRoot = mine(P.head);
  const yearEnd = doc(headRoot, P.head, 'Year-end message to employees (draft).docx', docx(['To our employees', 'Thank you for a year of hard work: enrollment grew, and every office moved to ATLAS.', 'Rest well over the break. We meet again in January.']), { tags: ['message'] }, 3);
  share(yearEnd, P.head, [P.hr], 'edit', 2);
  doc(headRoot, P.head, 'Travel authorities approved this month.csv', csv([['Employee', 'Destination', 'Dates'], ['Teresita Lopez', 'Naga City', dayName(12)], ['Elena Cruz', 'Legazpi City', `${dayName(9)} to ${dayName(8)}`]]), { tags: ['travel'] }, 1);
  const audit = sub(P.head, 'Audit papers (received)', headRoot, [], 7);
  const auditLink = uploadLink(audit, P.head, 'For the audit team: observation memoranda and their replies.', { days: 7, expires: 60 });
  received(audit, P.head, auditLink, 'Audit observation memorandum No. 2026-07.pdf', pdf('Audit observation memorandum', ['Cash advances not liquidated within the period: 3', 'Recommendation: require liquidation before a new cash advance']), { name: 'Audit Team Leader', email: 'audit.team@example.gov.ph' }, 'Please reply within 30 days.', 0, 2);
  trash(doc(headRoot, P.head, 'Year-end message (first draft).docx', docx(['To our employees (first draft)'])), P.head, 1);

  // HR
  const hrRoot = mine(P.hr);
  doc(hrRoot, P.hr, 'Service record requests.csv', csv([['Requested', 'Employee', 'Purpose', 'Status'], [dayName(6), 'Juan Dela Cruz', 'Loan', 'Released'], [dayName(2), 'Nestor Abello', 'Promotion papers', 'Being prepared']]), { tags: ['service record'] }, 2);
  doc(hrRoot, P.hr, 'Orientation slides for new faculty.pdf', pdf('Welcome to the school', ['Who we are', 'Your first week', 'Leave, payroll and your HR record in ATLAS']), { status: 'final', tags: ['orientation'] }, 22);
  const appointees = sub(P.hr, 'Requirements of new appointees (received)', hrRoot, [], 16);
  const apptLink = uploadLink(appointees, P.hr, 'New appointees: send your pre-employment requirements here.', { days: 16, expires: 14 });
  received(appointees, P.hr, apptLink, 'NBI clearance - Kristine Velasco.pdf', pdf('NBI clearance', ['Name: Kristine Velasco', 'No record on file']), { name: 'Kristine Velasco', email: 'kristine.velasco@example.com' }, 'My NBI clearance for my appointment as Instructor I.', 1, 6);
  received(appointees, P.hr, apptLink, 'Medical certificate - Kristine Velasco.pdf', pdf('Medical certificate', ['Fit to work']), { name: 'Kristine Velasco', email: 'kristine.velasco@example.com' }, '', 1, 5);
  trash(doc(hrRoot, P.hr, 'Orientation slides (old).pdf', pdf('Orientation (old)', ['Last year\'s slides'])), P.hr, 9);

  // Payroll
  const payRoot = mine(P.payroll);
  doc(payRoot, P.payroll, `Payroll calendar ${year + 1}.csv`, csv([['Pay period', 'Cut-off', 'Pay day'], ['1-15', '10th', '15th'], ['16-end', '25th', 'Last working day']]), { tags: ['payroll'] }, 5);
  doc(payRoot, P.payroll, `Remittances, ${monthName(1)}.csv`, csv([['Agency', 'Employees', 'Amount'], ['GSIS', '38', '412,560.00'], ['Pag-IBIG', '38', '7,600.00'], ['PhilHealth', '38', '96,150.00'], ['BIR (withholding tax)', '31', '188,420.35']]), { classification: 'confidential', tags: ['remittance'] }, 11);
  const bank = sub(P.payroll, 'Bank papers (received)', payRoot, [], 20);
  const bankLink = uploadLink(bank, P.payroll, 'For the bank: payroll account confirmations.', { days: 20, expires: 25 });
  received(bank, P.payroll, bankLink, 'Payroll accounts opened - batch 4.pdf', pdf('Payroll accounts opened', ['3 new payroll accounts opened for new appointees', 'ATM cards for release at the branch']), { name: 'Branch Operations Officer', email: 'branch.ops@example.com' }, 'The accounts of your three new appointees are open.', 2, 1);
  trash(doc(payRoot, P.payroll, 'Remittances (draft).csv', csv([['Agency', 'Amount']])), P.payroll, 4);

  // Library staff
  const libRoot = mine(P.staff);
  doc(libRoot, P.staff, 'Acquisitions list, 2nd semester.csv', csv([['Title', 'Copies', 'For'], ['Introduction to Programming (latest edition)', '5', 'IT 201'], ['Data Structures in Practice', '3', 'IT 202'], ['Philippine History: Sources and Readings', '4', 'GE 102']]), { tags: ['acquisitions'] }, 6);
  const hours = doc(libRoot, P.staff, 'Library hours during the break.docx', docx(['Library hours during the Christmas break', 'Open 29 and 30 December, 8 AM to 12 noon', 'Closed from 24 December to 1 January otherwise']), { tags: ['library'] }, 2);
  share(hours, P.staff, [P.head], 'view', 1);
  const donations = sub(P.staff, 'Book donations (received)', libRoot, [], 25);
  const donLink = uploadLink(donations, P.staff, 'For the alumni association: the list of donated books.', { days: 25, expires: 35 });
  received(donations, P.staff, donLink, 'List of donated books.pdf', pdf('Donated books', ['42 books: programming, agriculture and Filipino literature', 'Turned over by the alumni association']), { name: 'Alumni Association Secretary', email: 'alumni@example.org' }, 'The list of the books we turned over. Thank you for receiving them.', 3, 0);
  trash(doc(libRoot, P.staff, 'Acquisitions list (old).csv', csv([['Title', 'Copies']])), P.staff, 8);

  // ----- Document control: refused uploads and an integrity check -----
  for (const [name, who, days] of [['Setup.exe', P.staff, 9], ['Payroll macro.xlsm', P.payroll, 4]]) {
    if (who) D.docRefused.push({ at: at(days), name, by: who.id, code: 'blocked', reason: atlas(checkFile(Buffer.from('x'), name).reason), demo: true });
  }
  if (P.registrar) D.docRefused.push({ at: at(2), name: 'Recognition day video.mp4', by: P.registrar.id, code: 'size', reason: 'Recognition day video.mp4 is larger than 50 MB, the most accepted here.', demo: true });
  D.docRefused.sort((a, b) => a.at.localeCompare(b.at));
  if (!D.docIntegrity && admin) {
    const live = D.documents.reduce((n, d) => n + d.versions.length, 0);
    D.docIntegrity = { at: at(1, 2), by: admin.id, checked: live, problems: [], orphans: 0, demo: true };
  }
  return made;
}

// ----- Document circulation: forms for every audience, and the catalog's forms filled -----
// make: server/forms.js addDemo's maker ({ title, module, category, code, tag, description, audience,
// public, status, versions: [[username, daysAgo, note, lines]] }). notUsed(tag): a catalog form the
// school marks Not used here (put back when the demo goes).
export function moreFormsDemo(make, { notUsed = () => {}, catalog = [] } = {}) {
  const STAFF = ['admin', 'registrar', 'dean', 'teacher', 'hr', 'payroll', 'staff', 'accountant', 'budget', 'cashier', 'supply', 'approver'];
  const FIN = ['accountant', 'budget', 'cashier', 'supply', 'admin'];
  // Tools: a guide for each kind of user; the scanning guide is public, so job applicants and
  // enrollees find it signed out too.
  make({
    title: 'PDF Studio: join, sign and number your pages', module: 'tools', category: 'Guides', code: 'TLS-G-001', audience: STAFF,
    description: 'A two-page guide: put several scans into one PDF, add your signature, number the pages and save it small enough to upload.',
    versions: [['admin', 60, 'First issue', ['Add your files, drag the pages into order', 'Sign: draw or upload your signature, then place it', 'Number the pages and choose Export']], ['admin', 7, 'Signing steps updated', ['Add your files, drag the pages into order', 'Sign: draw, type or upload your signature, then place it on each page that needs it', 'Number the pages, choose Export, keep it under 10 MB']]],
  });
  make({
    title: 'Scanning your requirements with a phone', module: 'tools', category: 'Guides', code: 'TLS-G-002', audience: ['student', 'guardian'], public: true,
    description: 'For students, parents and applicants: how to take clear pictures of a report card, a birth certificate or a receipt, and send them as one PDF.',
    versions: [['admin', 35, 'First issue', ['Flat surface, good light, no shadow', 'The whole page in the picture, straight', 'Save the pictures of one document as one PDF, named after it']]],
  });
  make({
    title: 'Signing vouchers and reports in PDF Studio', module: 'tools', category: 'Guides', code: 'TLS-G-003', audience: ['accountant', 'budget', 'cashier', 'supply', 'approver', 'payroll', 'dean', 'admin'],
    description: 'For the offices that sign Finance papers: where each signature goes on a voucher, an ORS and a report, and how to keep the signed copy.',
    versions: [['admin', 28, 'First issue', ['Box A: the head of the requesting office', 'Box B: Budget; Box C: Accounting; Box D: the approving head', 'Keep the signed PDF with the voucher in Finance']]],
  });
  make({
    title: 'Office letterhead and memo layout', module: 'tools', category: 'Templates', code: 'TLS-T-001', audience: STAFF,
    description: 'The school\'s letterhead, the memo layout and the margins, for letters and memoranda made in PDF Studio.',
    versions: [['admin', 80, 'First issue', ['Letterhead: the school\'s name and address at the top', 'Memo: number, to, from, subject, date', 'Margins: 1 inch; font: 11 or 12 points']]],
  });
  make({
    title: 'Scanning guide (old)', module: 'tools', category: 'Guides', code: 'TLS-G-000', audience: STAFF, status: 'retired',
    description: 'Replaced by the PDF Studio guide.',
    versions: [['admin', 400, 'First issue', ['Scan at 300 dpi']]],
  });
  make({
    title: 'PDF Studio for the classroom (draft)', module: 'tools', category: 'Guides', code: 'TLS-G-004', audience: ['teacher', 'admin'], status: 'draft',
    description: 'For teachers: joining handouts and putting page numbers on a reviewer. Not out yet.',
    versions: [['admin', 1, 'Draft for the teachers to try', ['Join handouts into one PDF', 'Number the pages, add a header with the subject']]],
  });

  // Finance: students' own forms (fees), and the finance offices'.
  make({
    title: 'Request for a promissory note', module: 'fmis', category: 'Fees', code: 'FIN-F-014', audience: ['student', 'cashier', 'accountant', 'admin'],
    description: 'For a student who cannot pay the balance before the examination: the dates you promise to pay, signed by you and your parent or guardian.',
    versions: [['accountant.demo', 45, 'First issue', ['Student, program, year level, balance', 'Dates and amounts promised', 'Signatures: student, parent or guardian, the accountant']]],
  });
  make({
    title: 'Request for a refund of fees', module: 'fmis', category: 'Fees', code: 'FIN-F-015', audience: ['student', 'cashier', 'accountant', 'admin'],
    description: 'For an overpayment or a dropped subject paid in full. Attach the official receipt.',
    versions: [['accountant.demo', 30, 'First issue', ['Student, official receipt number, amount, reason', 'Approved by the accountant; paid by the cashier']]],
  });

  // The catalog's forms: most of them filled with a demo file (a reference form as the office's
  // layout), a few left awaiting their file, and one the demo school does not use.
  const LEFT = new Set(['T-03', 'T-26', 'T-28', 'T-31', 'T-64', 'T-71']); // still Awaiting file
  const NOT_USED = new Set(['T-45']); // Not used here: the demo school has no laboratory high school
  const twice = new Set(['T-01', 'T-11', 'T-13', 'T-21', 'T-32', 'T-35', 'T-40', 'T-62']);
  const KEEPER = { hris: 'hr.demo', fmis: 'accountant.demo', uis: 'registrar.demo', lms: 'registrar.demo', home: 'registrar.demo' };
  catalog.forEach((e, i) => {
    if (LEFT.has(e.tag)) return;
    if (NOT_USED.has(e.tag)) return notUsed(e.tag);
    const who = KEEPER[e.module] || 'registrar.demo';
    const first = 300 - i * 4;
    const lines = [e.kind === 'reference' ? 'The office\'s reference layout: ATLAS prints this from its records.' : 'Fill it in, sign it and hand it to the office named below.', `Kept by the ${e.office}.`];
    const versions = [[who, first, 'First issue', lines]];
    if (twice.has(e.tag)) versions.push([who, 3 + (i % 20), 'Layout updated to the current revision', [...lines, 'Current revision.']]);
    make({
      title: e.title, module: e.module, category: e.category, tag: e.tag, code: `${{ hris: 'HR', fmis: 'FIN', uis: 'REG', lms: 'LRN', home: 'GEN' }[e.module] || 'GEN'}-${e.kind === 'reference' ? 'R' : 'F'}-${String(100 + i)}`,
      audience: e.audience, public: Boolean(e.public), description: e.kind === 'reference' ? 'ATLAS prints this from its records. The copy here is the office\'s reference layout.' : '',
      versions,
    });
  });
}

// ----- Chat: conversations for every demo account, and reports for the administrator to decide -----
// h: server/chat.js addChatDemo's helpers (byName, thread, say, readAll, ids, at).
export function moreChatDemo(data, h) {
  const { byName, thread, say, readAll, directId, officeThreadId, at } = h;
  const P = Object.fromEntries(['teacher', 'student', 'registrar', 'hr', 'payroll', 'dean', 'cashier', 'accountant', 'budget', 'supply', 'head', 'staff', 'parent'].map((k) => [k, byName(`${k}.demo`)]));
  const admin = data.users.find((u) => u.role === 'admin' && u.status === 'active' && !u.demo) || null;
  const juan = byName('jdelacruz.demo');
  const direct = (a, b, createdBy = a) => (a && b ? thread({ id: directId(a.id, b.id), kind: 'direct', members: [a.id, b.id].sort(), createdBy: createdBy.id }) : null);
  const reports = [];
  const report = (m, th, reporter, reason, minutesAgo, decided = null) => {
    if (!m || !th || !reporter) return;
    const list = data.chatMessages.filter((x) => x.threadId === th.id && x.at < m.at).sort((a, b) => a.at.localeCompare(b.at)).slice(-5);
    const nameOf = (id) => data.users.find((u) => u.id === id)?.name || 'Former account';
    const r = {
      id: h.uuid(), messageId: m.id, threadId: th.id, reporterId: reporter.id, reason, at: at(minutesAgo), status: 'open', demo: true,
      snapshot: { author: nameOf(m.userId), authorId: m.userId, text: m.text, at: m.at, where: th.where, kind: th.kind, context: list.map((x) => ({ author: nameOf(x.userId), text: x.text, at: x.at })) },
    };
    if (decided && admin) Object.assign(r, { status: decided.status, closedBy: admin.id, closedAt: at(decided.minutesAgo), note: decided.note || '' });
    if (decided?.status === 'removed') Object.assign(m, { removedAt: at(decided.minutesAgo), removedBy: 'admin', text: '' });
    data.chatReports.push(r);
    reports.push(r);
  };

  // The finance offices' group, and pairs of colleagues who work together.
  const fin = [P.accountant, P.budget, P.cashier, P.supply, P.head, P.payroll].filter(Boolean);
  if (fin.length >= 3) {
    const th = thread({ id: h.uuid(), kind: 'group', title: 'Year-end closing', members: fin.map((u) => u.id), createdBy: (P.accountant || fin[0]).id });
    say(th, P.accountant, 60 * 50, 'Good morning, everyone. The year-end closing calendar is in Documents (Finance office → Year-end closing). Please check your office\'s dates.');
    say(th, P.budget, 60 * 49, 'Noted. Budget will finish the obligations of the pending POs before the 19th.');
    say(th, P.cashier, 60 * 26, 'The cashier stays open until 12 noon on the 29th and 30th for late payments.');
    say(th, P.supply, 60 * 25, 'The inventory count starts Monday. Please send one person from each office.');
    const last = say(th, P.head, 60 * 3, 'Thank you, all. Let us close the year clean: no voucher left waiting past the 19th.');
    if (last) last.reactions = { '👍': [P.accountant, P.budget, P.cashier].filter(Boolean).map((u) => u.id) };
    readAll(th, P.head, P.accountant, P.budget);
    if (P.cashier) th.reads[P.cashier.id] = at(60 * 25);
  }
  const lib = [P.staff, P.dean, P.teacher, P.registrar].filter(Boolean);
  if (lib.length >= 3) {
    const th = thread({ id: h.uuid(), kind: 'group', title: 'Library committee', members: lib.map((u) => u.id), createdBy: (P.staff || lib[0]).id });
    say(th, P.staff, 60 * 75, 'Good morning. The acquisitions list for the 2nd semester is in Documents. Please add the titles your subjects need by Friday.');
    say(th, P.teacher, 60 * 74, 'Thank you, Sir Nestor. I added two titles for IT 201 and IT 202.');
    say(th, P.dean, 60 * 48, 'Please include one more copy of the data structures book; the CS section is bigger this semester.');
    say(th, P.staff, 60 * 47, 'Noted, Dean. Four copies, then.');
    readAll(th, P.staff, P.dean);
  }
  const pair = (a, b, lines, readBy = []) => {
    const th = direct(a, b);
    if (!th) return null;
    for (const [who, min, text] of lines) say(th, who, min, text);
    readAll(th, ...readBy);
    return th;
  };
  pair(P.accountant, P.cashier, [
    [P.cashier, 180, 'Ma\'am Tess, the deposit slip from the scholarship sponsor came in through the upload link. Shall I issue the OR today?'],
    [P.accountant, 160, 'Yes, issue it today and send them a copy by e-mail. Put the grant in fund 05.'],
    [P.cashier, 150, 'Done po. OR 0451038.'],
  ], [P.accountant, P.cashier]);
  pair(P.budget, P.head, [
    [P.budget, 60 * 22, 'Good afternoon, Dr. Bautista. The budget call for next year is ready for your review; I shared the notes with you in Documents.'],
    [P.head, 60 * 20, 'Thank you, Ramil. I will read it tonight. Let us keep the new laboratory as the first priority.'],
  ], [P.budget]);
  pair(P.supply, P.accountant, [
    [P.supply, 95, 'Two quotations are in for the bond paper and folders. The lower one is Naga Office Supplies for the paper.'],
    [P.accountant, 70, 'Thanks, Edgar. Prepare the abstract and pass it to the BAC.'],
  ], [P.supply]);
  pair(P.staff, P.head, [
    [P.staff, 60 * 30, 'Good morning po. May the library open on the 29th and 30th for the students finishing their research?'],
    [P.head, 60 * 28, 'Yes, from 8 to 12 noon, like the cashier. Please post the hours.'],
    [P.staff, 60 * 27, 'Thank you po. I shared the notice with you in Documents.'],
  ], [P.staff, P.head]);
  pair(P.dean, P.teacher, [
    [P.dean, 60 * 8, 'Maria, the industry partner sent the signed MOA. Can you list the BSIT students for OJT next semester?'],
    [P.teacher, 60 * 7, 'Yes, Dean. I will send the list by Friday.'],
  ], [P.dean]);
  pair(admin, P.registrar, [
    [P.registrar, 60 * 70, 'Good morning. Can the class chats be turned on for the 2nd semester sections as soon as they open?'],
    [admin, 60 * 68, 'Yes. They open by themselves with each section; I will check the settings in System → Chat.'],
  ], [admin, P.registrar]);
  pair(admin, P.hr, [
    [P.hr, 60 * 5, 'Hello. The two new appointees need their ATLAS accounts before their first day on Monday.'],
    [admin, 60 * 4, 'Their accounts are ready. They sign in with their employee number; the passwords are in a sealed envelope at HR.'],
  ], [admin]);

  // A parent with their child's teacher, and with their child.
  const parentTeacher = pair(P.parent, P.teacher, [
    [P.parent, 60 * 12, 'Good evening po, Ma\'am. This is Carlo\'s mother. He was sick yesterday; he will bring the excuse letter tomorrow.'],
    [P.teacher, 60 * 11, 'Good evening. Thank you for letting me know. He can hand in the lab work on Monday.'],
  ], [P.teacher]);
  if (parentTeacher && P.parent) parentTeacher.reads[P.parent.id] = at(60 * 12);
  pair(P.parent, P.student, [
    [P.parent, 60 * 2, 'Anak, did you pay the balance at the cashier already?'],
    [P.student, 100, 'Not yet po, Ma. I will go tomorrow morning before class.'],
  ], [P.student]);

  // Office help desks: a teacher writes to HR; a student to the cashier; the payroll clerk to Accounting.
  const office = (officeId, person, lines, readBy = []) => {
    if (!person) return null;
    const th = thread({ id: officeThreadId(officeId, person.id), kind: 'office', officeId, personId: person.id, campusId: person.campusIds?.[0] || null, createdBy: person.id });
    for (const [who, min, text, asOffice] of lines) say(th, who, min, text, asOffice ? { office: officeId } : {});
    readAll(th, ...readBy);
    return th;
  };
  office('hr', P.teacher, [
    [P.teacher, 60 * 30, 'Good morning. May I request a certificate of employment for a bank loan?'],
    [P.hr, 60 * 29, 'Good morning, Ma\'am Maria. Yes; it will be ready on Wednesday afternoon. Please claim it at the HR office.', true],
  ], [P.teacher, P.hr]);
  office('cashier', P.student, [
    [P.student, 60 * 3, 'Good afternoon po. Can I pay my balance in two parts?'],
    [P.cashier, 60 * 2, 'Good afternoon. Yes: file a promissory note (Finance → Forms & downloads) and bring it to the cashier with your first payment.', true],
  ], [P.cashier]);
  office('accounting', P.payroll, [
    [P.payroll, 60 * 6, 'Hi, Accounting. The November remittances are ready for checking; the summary is in my Documents.'],
  ], []);

  // A second class chat, for the demo's other teacher (Juan Dela Cruz).
  if (juan) {
    const sec = data.sections.find((s) => s.teacherId === juan.id && data.enrollments.some((e) => e.sectionId === s.id && e.status === 'enrolled'));
    if (sec && !data.chatThreads.some((x) => x.id === h.classId(sec.id))) {
      const th = thread({ id: h.classId(sec.id), kind: 'class', sectionId: sec.id, createdBy: juan.id, studentsCanPost: true });
      const kids = data.enrollments.filter((e) => e.sectionId === sec.id && e.status === 'enrolled').map((e) => data.users.find((u) => u.id === e.studentId)).filter((u) => u?.status === 'active');
      say(th, juan, 60 * 40, 'Good day, class. Our long quiz is moved to Thursday because of the program on Wednesday.');
      say(th, kids[0], 60 * 39, 'Noted po, Sir.');
      const spam = say(th, kids[1], 60 * 20, 'Anyone want the answers for the long quiz? Message me, 50 pesos.');
      say(th, juan, 60 * 19, 'Please do not post that here. Study the lessons; the quiz is different for each of you anyway.');
      readAll(th, juan);
      th.where = `${data.courses.find((c) => c.id === sec.courseId)?.code || ''} ${sec.name}`.trim();
      report(spam, th, kids[0] || juan, 'Selling quiz answers in the class chat.', 60 * 19);
    }
  }
  // Reports in the demo's first class chat and group: one open, one kept, one removed earlier.
  const cls = data.chatThreads.find((x) => x.demo && x.kind === 'class' && x.createdBy === P.teacher?.id);
  if (cls && P.student) {
    cls.where = (() => {
      const s = data.sections.find((x) => x.id === cls.sectionId);
      return s ? `${data.courses.find((c) => c.id === s.courseId)?.code || ''} ${s.name}`.trim() : 'A class';
    })();
    const mates = data.enrollments.filter((e) => e.sectionId === cls.sectionId && e.status === 'enrolled' && e.studentId !== P.student.id).map((e) => data.users.find((u) => u.id === e.studentId)).filter((u) => u?.status === 'active');
    const rude = say(cls, mates[2] || mates[0], 60 * 5, 'Ang bagal mo naman, Carlo. Kaya ka laging late sa group work.');
    report(rude, cls, P.student, 'This was said about me in front of the whole class.', 60 * 4);
    const meme = say(cls, mates[3] || mates[1], 60 * 72, 'Lol, look at this: our teacher\'s face when the projector died 😂');
    report(meme, cls, mates[0], 'A joke about the teacher.', 60 * 71, { status: 'kept', minutesAgo: 60 * 60, note: 'A friendly joke; nothing unsafe. Kept.' });
    const link = say(cls, mates[3] || mates[1], 60 * 96, 'Free load here, just sign in with your school account: bit.example/freeload');
    report(link, cls, P.student, 'Looks like a scam asking for our passwords.', 60 * 95, { status: 'removed', minutesAgo: 60 * 90, note: 'A phishing link. Removed; the student was reminded of the rules.' });
  }
  for (const th of data.chatThreads) delete th.where;
  return reports;
}

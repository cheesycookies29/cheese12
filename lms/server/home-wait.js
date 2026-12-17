// The ATLAS home's day sheet ("Waiting for you"): every queue this person has in any system, in one list,
// grouped by time (late, then waiting, then new), each with its count, where it lives, and how long the oldest has
// waited. Worked out through each system's own routes, as the person (ask = ctx.invoke), so every permission and
// campus rule applies unchanged; a source that cannot be read is left out, never an error.
//
// "Late" is only ever said from a rule the school stores: a term's dates (classes began, the term ended,
// enrollment closes), HR's reminder rule for requests, Finance's days to deposit collections, an activity's due
// date. Where no rule is stored, the age is said in words and the line stays under "Waiting".
//
// An item: { id, group: 'late' | 'waiting' | 'new', system, count, fig?, title, detail, href, when, whenNote, tone,
//   panel?: { why, whyLate, context, bars?: { title, items: [{ label, detail, value }] }, rows?: { title, items:
//   [{ title, detail, n, tone, href }] }, action: { label, href } } } (bars.more: what the bars leave out, in words)
// passed: work that is not yet the person's (with the school, with HR): same shape, shown under a rule, quiet.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ymd = (v) => String(v || '').slice(0, 10);
const days = (from, to) => Math.round((Date.parse(`${ymd(to)}T00:00:00Z`) - Date.parse(`${ymd(from)}T00:00:00Z`)) / 86400000);
export const num = (n) => Number(n).toLocaleString('en-PH');
export const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
export const ageWords = (d) => (d <= 0 ? 'today' : plural(d, 'day'));
export const dueWords = (d) => (d < 0 ? `${plural(-d, 'day')} late` : d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${plural(d, 'day')}`);
// "23 November"; "23 Nov" when short.
export const dayMonth = (v, short = false) => {
  const [, m, d] = ymd(v).split('-').map(Number);
  return m ? `${d} ${short ? MONTHS[m - 1].slice(0, 3) : MONTHS[m - 1]}` : '';
};
const peso = (n) => `₱${Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
// "A, B and C"; past max: "A, B and 3 more".
export function listWords(items, max = 3) {
  const list = [...new Set(items.filter(Boolean))];
  if (list.length <= 1) return list[0] || '';
  if (list.length > max) return `${list.slice(0, max - 1).join(', ')} and ${list.length - max + 1} more`;
  return `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
}
// The most frequent values first: [[value, count], …].
const tally = (values) => [...values.reduce((m, v) => m.set(v, (m.get(v) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
const oldestFirst = (list, at) => list.slice().sort((a, b) => String(at(a)).localeCompare(String(at(b))));

export async function homeWait(user, { ask, may, data, today, reminders = { remindDays: 3 }, depositDays = 1 }) {
  const wait = [];
  const passed = [];
  const children = []; // a parent's children, for the home's "Your children" (as far as each link allows)
  const d = data;
  const term = d.terms?.find((t) => t.id === d.settings?.currentTermId) || null;
  const termOf = (id) => d.terms?.find((t) => t.id === id) || null;
  // One source that cannot be read (a route refused, a record of an unexpected shape) leaves its lines out only.
  const part = async (fn) => {
    try {
      await fn();
    } catch {}
  };

  // ----- Learn: enrollment requests and applicants (the registrar's queues, Admin panel) -----
  await part(async () => {
    if (may('enrollment.manage')) {
      const list = (await ask('/api/admin/enrollments?status=pending')) || [];
      if (list.length) {
        const sorted = oldestFirst(list, (e) => e.createdAt);
        const age = days(sorted[0].createdAt, today);
        const students = new Set(list.map((e) => e.studentId)).size;
        const subjects = tally(list.map((e) => e.section?.course?.code || '?'));
        // Late: waiting while classes of the request's term have already begun (the term's own start date).
        const begun = list.filter((e) => { const t = termOf(e.termId); return t?.startDate && t.startDate <= today; });
        const began = begun.length ? termOf(begun[0].termId).startDate : null;
        // Seats, for the subjects whose requested sections are full or nearly full ("A is full, B has 1 seat left").
        const seats = new Map(); // course code → Map(section name → seats left)
        for (const e of list) {
          if (!e.section) continue;
          const left = e.section.capacity - e.section.taken;
          if (left > 2) continue;
          const m = seats.get(e.section.course.code) || new Map();
          m.set(e.section.name, Math.max(0, left));
          seats.set(e.section.course.code, m);
        }
        const seatWords = (code) => [...(seats.get(code) || new Map())].sort((a, b) => a[0].localeCompare(b[0])).map(([n, left]) => (left ? `${n} has ${plural(left, 'seat')} left` : `${n} is full`)).join(', ');
        const top = subjects.slice(0, 5);
        const rest = subjects.slice(5);
        wait.push({
          id: 'enrollment', group: began ? 'late' : 'waiting', system: 'Admin panel', count: list.length,
          title: list.length === 1 ? 'Enrollment request to review' : 'Enrollment requests to review',
          detail: `from ${plural(students, 'student')}${subjects.length ? `, most for ${listWords(subjects.slice(0, 2).map(([c]) => c), 2)}` : ''}`,
          href: '/admin#/enrollment', when: ageWords(age), whenNote: began ? `classes began ${dayMonth(began, true)}` : 'the oldest', tone: began ? 'late' : age >= 7 ? 'soon' : '',
          panel: {
            why: began ? `The oldest has waited ${ageWords(age)}. Classes began on ${dayMonth(began)}: ${begun.length === list.length ? 'these students go' : `${plural(new Set(begun.map((e) => e.studentId)).size, 'student')} ${new Set(begun.map((e) => e.studentId)).size === 1 ? 'goes' : 'go'}`} to class without a confirmed section.` : `The oldest has waited ${ageWords(age)}.`,
            whyLate: Boolean(began),
            context: ymd(sorted[0].createdAt) === ymd(sorted.at(-1).createdAt) ? `From ${plural(students, 'student')}, all sent on ${dayMonth(sorted[0].createdAt)}.` : `From ${plural(students, 'student')}, sent between ${dayMonth(sorted[0].createdAt)} and ${dayMonth(sorted.at(-1).createdAt)}.`,
            bars: {
              title: 'By subject',
              items: top.map(([code, n]) => ({ label: code, detail: seatWords(code), value: n })),
              more: rest.length ? `And ${plural(rest.reduce((a, [, n]) => a + n, 0), 'request')} for ${plural(rest.length, 'other subject')}, ${listWords(rest.map(([c]) => c), 3)}.` : '',
            },
            rows: {
              title: 'Oldest first',
              items: sorted.slice(0, 5).map((e) => ({
                title: e.student?.name || 'Student',
                detail: [e.student?.program && `${e.student.program} ${e.student.yearLevel || ''}`.trim(), e.section && `${e.section.course.code} ${e.section.name}, ${num(e.section.taken)} of ${num(e.section.capacity)} seats taken`].filter(Boolean).join(' · '),
                n: ageWords(days(e.createdAt, today)), tone: began ? 'late' : '', href: '/admin#/enrollment',
              })),
            },
            action: { label: 'Review in Admin panel', href: '/admin#/enrollment' },
          },
        });
      }
    }
  });
  await part(async () => {
    if (may('students.manage')) {
      const list = (await ask('/api/admin/users?role=student&status=pending')) || [];
      if (list.length) {
        const sorted = oldestFirst(list, (u) => u.appliedAt || u.createdAt);
        const age = days(sorted[0].appliedAt || sorted[0].createdAt, today);
        const programs = tally(list.map((u) => u.program).filter(Boolean)).map(([p]) => p);
        wait.push({
          id: 'applicants', group: 'waiting', system: 'Admin panel', count: list.length,
          title: list.length === 1 ? 'Applicant to admit' : 'Applicants to admit',
          detail: programs.length ? `for ${listWords(programs)}` : 'admit or decline each application',
          href: '/admin#/applicants', when: ageWords(age), whenNote: 'the oldest', tone: age >= 7 ? 'soon' : '',
          panel: {
            why: `The oldest applied ${age <= 0 ? 'today' : `${ageWords(age)} ago`}.`,
            context: 'Each applicant waits for you to admit or decline the application; once admitted, they get a student number and can sign in.',
            rows: { title: 'Oldest first', items: sorted.slice(0, 5).map((u) => ({ title: u.name, detail: [u.program, u.registrationDetails?.studentType === 'new' ? 'new student' : u.registrationDetails?.studentType].filter(Boolean).join(' · '), n: ageWords(days(u.appliedAt || u.createdAt, today)), href: '/admin#/applicants' })) },
            action: { label: 'Open Applicants', href: '/admin#/applicants' },
          },
        });
      }
    }
  });

  // ----- Academic: grade sheets, grade changes, document requests, assessments -----
  await part(async () => {
    if (may('academic.view')) {
      const sheetLine = (sheets, { id, title, at, by, href, verb }) => {
        if (!sheets.length) return;
        const sorted = oldestFirst(sheets, at);
        const age = days(at(sorted[0]), today);
        const ended = sorted.find((s) => { const t = termOf(s.termId); return t?.endDate && t.endDate < today; });
        const endedOn = ended ? termOf(ended.termId).endDate : null;
        wait.push({
          id, group: endedOn ? 'late' : 'waiting', system: 'Academic', count: sheets.length, title: title(sheets.length),
          detail: sheets.length === 1 ? `${sorted[0].code} ${sorted[0].section}, ${by(sorted[0])}` : listWords(sorted.map((s) => `${s.code} ${s.section}`)),
          href, when: ageWords(age), whenNote: endedOn ? `its term ended ${dayMonth(endedOn, true)}` : `since it was ${verb}`, tone: endedOn ? 'late' : '',
          panel: {
            why: endedOn ? `The oldest was ${verb} ${ageWords(age)} ago, and its term (${ended.termName}) ended on ${dayMonth(endedOn)}.` : `The oldest was ${verb} ${age <= 0 ? 'today' : `${ageWords(age)} ago`}.`,
            whyLate: Boolean(endedOn),
            context: 'Students see these grades on their record once they are posted.',
            rows: { title: 'Oldest first', items: sorted.slice(0, 5).map((s) => ({ title: `${s.code} ${s.section} · ${s.title}`, detail: [s.termName, `${plural(s.students, 'student')}`, by(s)].filter(Boolean).join(' · '), n: ageWords(days(at(s), today)), tone: endedOn && termOf(s.termId)?.endDate < today ? 'late' : '', href: `/academic/#/grade-sheets/${s.sectionId}` })) },
            action: { label: 'Open Grade sheets', href },
          },
        });
      };
      if (may('grades.approve')) {
        const r = await ask('/api/academic/grade-sheets?status=submitted');
        sheetLine(r?.sheets || [], { id: 'sheets-approve', title: (n) => (n === 1 ? 'Grade sheet to approve' : 'Grade sheets to approve'), at: (s) => s.submittedAt, by: (s) => `from ${s.submittedBy || s.teacher}`, href: '/academic/#/grade-sheets?status=submitted', verb: 'sent' });
        const changes = ((await ask('/api/academic/changes')) || []).filter((c) => c.status === 'pending');
        if (changes.length) {
          const sorted = oldestFirst(changes, (c) => c.createdAt);
          const age = days(sorted[0].createdAt, today);
          wait.push({
            id: 'changes', group: 'waiting', system: 'Academic', count: changes.length, title: changes.length === 1 ? 'Grade change to decide' : 'Grade changes to decide',
            detail: listWords(sorted.map((c) => `${c.courseCode}${c.kind === 'inc' ? ' (INC completion)' : ''}`)),
            href: '/academic/#/changes', when: ageWords(age), whenNote: 'the oldest', tone: '',
          });
        }
      }
      if (may('academic.records')) {
        const r = await ask('/api/academic/grade-sheets?status=approved');
        sheetLine(r?.sheets || [], { id: 'sheets-post', title: (n) => (n === 1 ? 'Approved grade sheet to post' : 'Approved grade sheets to post'), at: (s) => s.approvedAt, by: (s) => `approved by ${s.approvedBy || 'the dean'}`, href: '/academic/#/grade-sheets?status=approved', verb: 'approved' });
        const reqs = (await ask('/api/academic/requests')) || [];
        const work = reqs.filter((x) => ['paid', 'processing', 'ready'].includes(x.status));
        const unpaid = reqs.filter((x) => x.status === 'requested');
        if (work.length) {
          const sorted = oldestFirst(work, (x) => x.createdAt);
          const age = days(sorted[0].createdAt, today);
          const n = (st) => work.filter((x) => x.status === st).length;
          const parts = [n('ready') && `${num(n('ready'))} to release`, n('processing') && `${num(n('processing'))} being prepared`, n('paid') && `${num(n('paid'))} just paid`].filter(Boolean);
          wait.push({
            id: 'requests', group: 'waiting', system: 'Academic', count: work.length, title: work.length === 1 ? 'Document request to work on' : 'Document requests to work on',
            detail: parts.join(', '), href: '/academic/#/requests', when: ageWords(age), whenNote: 'the oldest', tone: '',
            panel: {
              why: `The oldest was asked for ${age <= 0 ? 'today' : `${ageWords(age)} ago`}.`,
              context: unpaid.length ? `${plural(unpaid.length, 'more request')} ${unpaid.length === 1 ? 'waits' : 'wait'} for the student to pay at the cashier.` : '',
              rows: { title: 'Oldest first', items: sorted.slice(0, 5).map((x) => ({ title: `${x.typeLabel}${x.copies > 1 ? ` ×${x.copies}` : ''}`, detail: `${x.student?.name || ''} · ${x.refNo}`, n: { ready: 'To release', processing: 'Being prepared', paid: 'Paid' }[x.status], nNote: ageWords(days(x.createdAt, today)), href: '/academic/#/requests' })) },
              action: { label: 'Open Document requests', href: '/academic/#/requests' },
            },
          });
        }
        if (unpaid.length) {
          const age = days(oldestFirst(unpaid, (x) => x.createdAt)[0].createdAt, today);
          passed.push({ id: 'requests-unpaid', group: 'passed', system: 'Academic', count: unpaid.length, title: unpaid.length === 1 ? 'Document request waiting for payment' : 'Document requests waiting for payment', detail: 'the student pays at the cashier first', href: '/academic/#/requests', when: ageWords(age), whenNote: 'the oldest', tone: '' });
        }
        const a = term ? await ask('/api/academic/assessments') : null;
        const enlisted = a?.counts?.enlisted || 0;
        if (enlisted && term?.enrollEnd) {
          const left = days(today, term.enrollEnd);
          wait.push({
            id: 'assess', group: left < 0 ? 'late' : 'waiting', system: 'Academic', count: enlisted, title: enlisted === 1 ? 'Enlisted student to assess' : 'Enlisted students to assess',
            detail: 'fees from the approved fee schedule', href: '/academic/#/assessments?status=enlisted',
            when: left < 0 ? dueWords(left) : `by ${dayMonth(term.enrollEnd)}`, whenNote: left < 0 ? `enrollment closed ${dayMonth(term.enrollEnd, true)}` : 'enrollment closes', tone: left < 0 ? 'late' : left <= 7 ? 'soon' : '',
          });
        }
      }
    }
  });

  // ----- People: requests to decide, and the person's own requests on their way -----
  await part(async () => {
    if (may('leave.approve')) {
      const list = (await ask('/api/hris/requests?status=pending')) || [];
      if (list.length) {
        const sorted = list.slice().sort((a, b) => (b.waiting?.days || 0) - (a.waiting?.days || 0));
        const age = sorted[0].waiting?.days || 0;
        const over = list.filter((r) => (r.waiting?.days || 0) >= reminders.remindDays);
        wait.push({
          id: 'leave', group: over.length ? 'late' : 'waiting', system: 'People', count: list.length, title: list.length === 1 ? 'Request to decide' : 'Requests to decide',
          detail: listWords(sorted.map((r) => `${r.typeName.toLowerCase()} for ${r.employeeName.split(', ').reverse().join(' ')}`), 2),
          href: '/hris/#/leave?tab=requests', when: ageWords(age), whenNote: over.length ? `past the ${reminders.remindDays}-day reminder` : 'the oldest', tone: over.length ? 'late' : '',
          panel: {
            why: over.length ? `${over.length === 1 ? 'One request has' : `${num(over.length)} requests have`} waited ${reminders.remindDays} days or more, when ATLAS reminds the approvers.` : `The oldest has waited ${ageWords(age)}.`,
            whyLate: Boolean(over.length),
            context: 'Approving or returning a request is done in People, with the leave balance beside it.',
            rows: { title: 'Longest waiting first', items: sorted.slice(0, 5).map((r) => ({ title: r.employeeName.split(', ').reverse().join(' '), detail: `${r.typeName} · ${r.startDate === r.endDate ? dayMonth(r.startDate) : `${dayMonth(r.startDate)} to ${dayMonth(r.endDate)}`}${r.days ? ` · ${plural(r.days, 'day')}` : ''}`, n: ageWords(r.waiting?.days || 0), tone: (r.waiting?.days || 0) >= reminders.remindDays ? 'late' : '', href: '/hris/#/leave?tab=requests' })) },
            action: { label: 'Decide in People', href: '/hris/#/leave?tab=requests' },
          },
        });
      }
    }
  });
  await part(async () => {
    if (user.employeeId && !['student', 'guardian', 'applicant'].includes(user.role)) {
      const mine = ((await ask('/api/hris/me/requests')) || []).filter((r) => r.status === 'pending');
      if (mine.length) {
        const sorted = oldestFirst(mine, (r) => r.filedAt || r.createdAt);
        const age = days(sorted[0].filedAt || sorted[0].createdAt, today);
        passed.push({ id: 'my-requests', group: 'passed', system: 'People', count: mine.length, title: mine.length === 1 ? `Your ${sorted[0].typeName.toLowerCase()} request` : 'Your requests', detail: mine.length === 1 ? `${dayMonth(sorted[0].startDate)}${sorted[0].endDate !== sorted[0].startDate ? ` to ${dayMonth(sorted[0].endDate)}` : ''}, waiting for a decision` : 'waiting for a decision', href: '/hris/#/me/requests', when: ageWords(age), whenNote: 'since you filed', tone: '' });
      }
    }
  });

  // ----- Finance: vouchers, purchase requests, collections to deposit -----
  await part(async () => {
    if (may('finance.view')) {
      const steps = [['finance.accounts', (x) => x.status === 'draft' && x.submitted, 'to certify'], ['finance.approve', (x) => x.status === 'certified', 'to approve'], ['finance.disburse', (x) => x.status === 'approved', 'to pay']].filter(([p]) => may(p));
      if (steps.length) {
        const dvs = (await ask('/api/finance/dvs?status=open&limit=10000')) || [];
        const mine = dvs.filter((x) => steps.some(([, is]) => is(x)));
        if (mine.length) {
          const sorted = oldestFirst(mine, (x) => x.date || x.createdAt);
          const age = days(sorted[0].date || sorted[0].createdAt, today);
          const verbs = steps.filter(([, is]) => mine.some(is)).map(([, , v]) => v);
          wait.push({
            id: 'vouchers', group: 'waiting', system: 'Finance', count: mine.length, title: `${mine.length === 1 ? 'Voucher' : 'Vouchers'} ${listWords(verbs)}`,
            detail: `${peso(mine.reduce((a, x) => a + (Number(x.net) || 0), 0))} net${mine.length <= 2 ? `, to ${listWords(mine.map((x) => x.payee?.name))}` : ''}`,
            href: '/finance/#/dvs', when: ageWords(age), whenNote: mine.length === 1 ? 'since its date' : 'the oldest, by date', tone: '',
            panel: {
              why: `The oldest is dated ${dayMonth(sorted[0].date)}, ${ageWords(age)} ago.`,
              context: 'Each voucher opens in Finance with its supporting documents and the step that is yours.',
              rows: { title: 'Oldest first', items: sorted.slice(0, 5).map((x) => ({ title: x.payee?.name || 'Payee', detail: `${x.no || 'No number yet'} · ${String(x.particulars || '').slice(0, 80)}`, n: peso(x.net), nNote: steps.find(([, is]) => is(x))?.[2] || '', href: `/finance/#/dvs/${x.id}` })) },
              action: { label: 'Open Vouchers', href: '/finance/#/dvs' },
            },
          });
        }
      }
      if (may('finance.approve')) {
        const prs = ((await ask('/api/finance/prs')) || []).filter((x) => x.status === 'submitted');
        if (prs.length) {
          const sorted = oldestFirst(prs, (x) => x.date || x.createdAt);
          const age = days(sorted[0].date || sorted[0].createdAt, today);
          wait.push({ id: 'prs', group: 'waiting', system: 'Finance', count: prs.length, title: prs.length === 1 ? 'Purchase request to approve' : 'Purchase requests to approve', detail: prs.length === 1 ? `${sorted[0].purpose}, ${peso(sorted[0].total)}` : `${peso(prs.reduce((a, x) => a + (Number(x.total) || 0), 0))} in all`, href: prs.length === 1 ? `/finance/#/prs/${sorted[0].id}` : '/finance/#/prs', when: ageWords(age), whenNote: prs.length === 1 ? 'since its date' : 'the oldest, by date', tone: '' });
        }
      }
      if (may('finance.collect')) {
        const rcds = ((await ask('/api/finance/rcds')) || []).filter((r) => !r.deposit && (!r.collectorId || r.collectorId === user.id || user.role === 'admin'));
        if (rcds.length) {
          const sorted = oldestFirst(rcds, (r) => r.date);
          const late = rcds.filter((r) => r.overdue);
          const by = addDays(sorted[0].date, depositDays);
          const left = days(today, by);
          wait.push({
            id: 'deposit', group: late.length || left <= 0 ? 'late' : 'waiting', system: 'Finance', count: rcds.length, title: rcds.length === 1 ? 'Collection report to deposit' : 'Collection reports to deposit',
            detail: `${peso(rcds.reduce((a, r) => a + (Number(r.total) || 0), 0))}${rcds.length === 1 ? `, report ${sorted[0].no}` : ''}`,
            href: rcds.length === 1 ? `/finance/#/rcds/${sorted[0].id}` : '/finance/#/rcds',
            when: left < 0 ? dueWords(left) : left === 0 ? 'today' : `by ${dayMonth(by)}`,
            whenNote: `deposit within ${plural(depositDays, 'day')}`, tone: left < 0 || late.length ? 'late' : left === 0 ? 'soon' : '',
          });
        }
      }
    }
  });

  // ----- Documents: files received through the person's upload links and not reviewed, checked out, shared this week -----
  await part(async () => {
    if (!['guardian', 'applicant'].includes(user.role) && d.documents) {
      const got = d.documents.filter((x) => !x.trashedAt && x.ownerId === user.id && x.reviewed === false);
      if (got.length) {
        const sorted = oldestFirst(got, (x) => x.createdAt);
        const age = days(sorted[0].createdAt, today);
        wait.push({ id: 'received', group: age <= 2 ? 'new' : 'waiting', system: 'Documents', count: got.length, title: got.length === 1 ? 'File received, not reviewed' : 'Files received, not reviewed', detail: 'sent through your upload links', href: '/documents/#/received', when: age <= 2 ? '' : ageWords(age), whenNote: age <= 2 ? '' : 'the oldest', tone: '' });
      }
      // Files checked out to the person: others cannot change them until they are checked back in (or the check-out ends).
      const out = d.documents.filter((x) => !x.trashedAt && x.checkout?.userId === user.id && ymd(x.checkout.until) >= today);
      if (out.length) {
        const sorted = oldestFirst(out, (x) => x.checkout.until);
        const left = days(today, sorted[0].checkout.until);
        wait.push({ id: 'checked-out', group: 'waiting', system: 'Documents', count: out.length, title: out.length === 1 ? 'File checked out to you' : 'Files checked out to you', detail: out.length === 1 ? `${sorted[0].title}; check it in when you are done, so others can change it` : 'check them in when you are done, so others can change them', href: out.length === 1 ? `/documents/#/doc/${sorted[0].id}` : '/documents/#/recent', when: dueWords(left), whenNote: 'the check-out ends', tone: left <= 0 ? 'soon' : '' });
      }
      // Documents named people shared with the person this week: new to them.
      const shared = d.documents.filter((x) => !x.trashedAt && x.ownerId !== user.id && x.checkout?.userId !== user.id && (x.acl || []).some((g) => g.type === 'user' && g.id === user.id && g.at && days(g.at, today) < 7 && (!g.until || ymd(g.until) >= today)));
      if (shared.length) wait.push({ id: 'shared', group: 'new', system: 'Documents', count: shared.length, title: shared.length === 1 ? 'Document shared with you this week' : 'Documents shared with you this week', detail: listWords(shared.map((x) => x.title), 2), href: '/documents/#/shared', when: '', whenNote: '', tone: '' });
    }
  });

  // ----- Learn: the teacher's grading, the student's activities, the parent's children -----
  await part(async () => {
    if (user.role === 'teacher') {
      const h = await ask('/api/home');
      const items = (h?.toGrade || []).filter((a) => a.waiting > 0);
      const n = items.reduce((a, x) => a + x.waiting, 0);
      if (n) {
        const ids = new Set(items.map((a) => a.id));
        const subs = (d.submissions || []).filter((s) => ids.has(s.assignmentId) && s.submittedAt && s.score == null);
        const first = oldestFirst(subs, (s) => s.submittedAt)[0];
        const age = first ? days(first.submittedAt, today) : null;
        wait.push({
          id: 'grade', group: 'waiting', system: 'Learn', count: n, title: n === 1 ? 'Submission to grade' : 'Submissions to grade',
          detail: listWords(items.sort((a, b) => b.waiting - a.waiting).map((a) => `${a.title} (${a.class?.course?.code || ''})`), 2),
          href: '/lms/#/home', when: age == null ? '' : ageWords(age), whenNote: age == null ? '' : 'the oldest', tone: '',
          panel: {
            why: age == null ? `${plural(n, 'submission')} ${n === 1 ? 'waits' : 'wait'} for your grade.` : `The oldest was handed in ${age <= 0 ? 'today' : `${ageWords(age)} ago`}.`,
            context: 'Students see their score once you grade it.',
            bars: { title: 'By activity', items: items.slice(0, 6).map((a) => ({ label: a.title, detail: a.class?.course?.code ? `${a.class.course.code} ${a.class.name}` : '', value: a.waiting })) },
            action: { label: 'Grade in Learn', href: '/lms/#/home' },
          },
        });
      }
    }
  });
  await part(async () => {
    if (user.role === 'student') {
      const h = await ask('/api/home');
      const due = h?.due || [];
      const byClass = new Map();
      for (const a of due) {
        const key = a.sectionId;
        if (!byClass.has(key)) byClass.set(key, []);
        byClass.get(key).push(a);
      }
      for (const list of byClass.values()) {
        const sorted = list.slice().sort((a, b) => String(a.dueAt || '9').localeCompare(String(b.dueAt || '9')));
        const first = sorted[0];
        const c = first.class?.course;
        const left = first.dueAt ? days(today, first.dueAt) : null;
        const late = sorted.filter((a) => a.overdue || (a.dueAt && days(today, a.dueAt) <= 0));
        wait.push({
          id: `class-${first.sectionId}`, group: late.length ? 'late' : 'due', system: c ? `${c.code}` : 'Learn', count: list.length,
          title: `${list.length === 1 ? 'Activity' : 'Activities'} to do in ${c?.title || 'your class'}`,
          detail: listWords(sorted.map((a) => a.title), 2),
          href: `/lms/#/classes/${first.sectionId}`, when: left == null ? '' : dueWords(left), whenNote: left == null ? '' : `${first.kind === 'quiz' ? 'closes' : 'due'} ${dayMonth(first.dueAt, true)}`, tone: late.length ? 'late' : left != null && left <= 2 ? 'soon' : '',
          panel: {
            why: late.length ? `${late.length === 1 ? 'One is' : `${num(late.length)} are`} due today or past the due date.` : left == null ? `${plural(list.length, 'activity', 'activities')} to do.` : `The first ${first.kind === 'quiz' ? 'closes' : 'is due'} ${dueWords(left)}.`,
            whyLate: Boolean(late.length),
            context: [c && `${c.code} · ${c.title}`, first.class?.teacher?.name].filter(Boolean).join(' · '),
            rows: { title: 'In order', items: sorted.map((a) => ({ title: a.title, detail: [a.kind === 'quiz' ? 'Quiz' : 'Task', a.points ? `${num(a.points)} points` : ''].filter(Boolean).join(' · '), n: a.dueAt ? dueWords(days(today, a.dueAt)) : 'no due date', nNote: a.dueAt ? `${dayMonth(a.dueAt, true)}, ${a.dueAt.slice(11, 16) === '23:59' ? '11:59 PM' : a.dueAt.slice(11, 16)}` : '', tone: a.overdue ? 'late' : '', href: `/lms/#/classes/${a.sectionId}` })) },
            action: { label: 'Open the class', href: `/lms/#/classes/${first.sectionId}` },
          },
        });
      }
      // Document requests: one to pay is the student's own work; the rest is with the school.
      const reqs = (await ask('/api/academic/my/requests')) || [];
      for (const x of reqs.filter((r) => r.status === 'requested' && r.order?.status === 'open')) {
        wait.push({ id: `pay-${x.id}`, group: 'waiting', system: 'Finance', count: 1, title: `Pay ${peso(x.order.total)} for your ${x.typeLabel}${x.copies > 1 ? ` ×${x.copies}` : ''}`, detail: `at the cashier, order of payment ${x.order.no}; the registrar prepares it once it is paid`, href: '/academic/#/me/requests', when: ageWords(days(x.createdAt, today)), whenNote: 'since you asked', tone: '' });
      }
      for (const x of reqs.filter((r) => r.status === 'ready')) {
        wait.push({ id: `claim-${x.id}`, group: 'waiting', system: 'Academic', count: 1, title: `Claim your ${x.typeLabel}`, detail: `ready at the registrar's office, ${x.refNo}`, href: '/academic/#/me/requests', when: '', whenNote: '', tone: '' });
      }
      for (const x of reqs.filter((r) => ['paid', 'processing'].includes(r.status))) {
        passed.push({ id: `req-${x.id}`, group: 'passed', system: 'Academic', count: 1, title: `Your ${x.typeLabel}`, detail: 'the registrar is preparing it', href: '/academic/#/me/requests', when: ageWords(days(x.createdAt, today)), whenNote: 'since you asked', tone: '' });
      }
      const pending = h?.requests || [];
      if (pending.length) {
        const sorted = oldestFirst(pending, (e) => e.createdAt);
        passed.push({ id: 'my-enrollment', group: 'passed', system: 'Learn', count: pending.length, title: pending.length === 1 ? `Your request for ${sorted[0].section?.course?.code || 'a class'}` : 'Your enrollment requests', detail: pending.length === 1 ? 'with the registrar; you get a notification once it is decided' : `${listWords(sorted.map((e) => e.section?.course?.code))}, with the registrar`, href: '/lms/#/enroll/mine', when: ageWords(days(sorted[0].createdAt, today)), whenNote: 'since you asked', tone: '' });
      }
    }
  });
  await part(async () => {
    if (user.role === 'guardian') {
      const kids = (await ask('/api/guardian/children')) || [];
      for (const k of kids) {
        children.push({ id: k.student.id, name: k.student.name, program: [k.student.program?.code, k.student.yearLevel].filter(Boolean).join(' '), relationship: k.relationship || '', average: k.average ?? null, attendance: k.attendance?.rate ?? null, classes: k.enrollment?.classes ?? null, due: k.activities?.due ?? null });
        for (const a of k.alerts || []) {
          const m = /^(\d+) (.*)$/.exec(a.text);
          const line = {
            id: `child-${k.student.id}-${wait.length + passed.length}`, system: k.student.name, count: m ? Number(m[1]) : null,
            title: (m ? m[2] : a.text).replace(/^./, (c) => c.toUpperCase()), detail: [k.student.program?.code && `${k.student.program.code} ${k.student.yearLevel}`].filter(Boolean).join(''),
            href: `/lms/#/children/${k.student.id}`, when: '', whenNote: '', tone: a.kind === 'bad' ? 'late' : '',
          };
          if (a.kind === 'info') passed.push({ ...line, group: 'passed' });
          else wait.push({ ...line, group: a.kind === 'bad' ? 'late' : 'waiting' });
        }
      }
    }
  });

  const order = { late: 0, due: 1, waiting: 2, new: 3 };
  wait.sort((a, b) => order[a.group] - order[b.group]);
  // "the oldest" only makes sense over several items: one item has simply waited that long.
  for (const x of [...wait, ...passed]) if (x.count === 1 && x.whenNote === 'the oldest') x.whenNote = 'waiting';
  return user.role === 'guardian' ? { wait, passed, children } : { wait, passed };
}

function addDays(v, n) {
  const t = new Date(`${ymd(v)}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

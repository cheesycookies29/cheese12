// The ATLAS home's day sheet ("Waiting for you"): every queue this person has in any system, in one list,
// grouped by time (late, costing pay, due, waiting, new), each with its count, where it lives, and how long the oldest
// has waited. Worked out through each system's own routes, as the person (ask = ctx.invoke), so every permission and
// campus rule applies unchanged; a source that cannot be read is left out, never an error.
//
// An item reads the same here as on its own system's dashboard: "late" and "soon" come from that dashboard's rule
// (named at each part below), the age counts from the same date, and the note under it says which ("since 30
// September"). Where no rule is stored, the age is said in words and the line stays under "Waiting".
//
// An item: { id, group: 'late' | 'pay' | 'due' | 'waiting' | 'new', system, count, fig?, title, detail, href, when,
//   whenNote, tone, panel?: { why, whyLate, context, bars?: { title, items: [{ label, detail, value }] }, rows?: { title,
//   items: [{ title, detail, n, nNote, tone, href }] }, action: { label, href } } } (bars.more: what the bars leave out)
// passed: work that is not yet the person's (with the school, with HR): same shape, shown under a rule, quiet.
// next (a parent): the children's next activity due, for the empty sheet ("Nothing waits for you").

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// The day of a date or a time stamp, in Philippine time (as the dashboards' localYmd): a request sent at 7 AM on
// 30 September (23:00 UTC the day before) was sent on 30 September.
const MANILA = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' });
// A time without a zone ("2026-12-22T17:00", a due time) is already Philippine time.
const ymd = (v) => {
  const s = String(v || '');
  if (!/(Z|[+-]\d\d:?\d\d)$/.test(s)) return s.slice(0, 10);
  const t = Date.parse(s);
  return Number.isNaN(t) ? s.slice(0, 10) : MANILA.format(t);
};
// "5:00 PM" from "17:00" (or a time stamp's time).
const timeWords = (v) => {
  const [h, m] = String(v || '').slice(0, 5).split(':').map(Number);
  return Number.isNaN(h) ? '' : `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
const days = (from, to) => Math.round((Date.parse(`${ymd(to)}T00:00:00Z`) - Date.parse(`${ymd(from)}T00:00:00Z`)) / 86400000);
export const num = (n) => Number(n).toLocaleString('en-PH');
export const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
export const ageWords = (d) => (d <= 0 ? 'today' : plural(d, 'day'));
export const dueWords = (d) => (d < 0 ? `${plural(-d, 'day')} late` : d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${plural(d, 'day')}`);
// "23 November" (the dashboards write months in full); "23 Nov" only when asked for.
export const dayMonth = (v, short = false) => {
  const [, m, d] = ymd(v).split('-').map(Number);
  return m ? `${d} ${short ? MONTHS[m - 1].slice(0, 3) : MONTHS[m - 1]}` : '';
};
const weekdayMonth = (v) => (ymd(v) ? `${WEEKDAYS[new Date(`${ymd(v)}T00:00:00Z`).getUTCDay()]} ${dayMonth(v)}` : '');
// "since 30 September": what an age counts from.
const since = (v) => `since ${dayMonth(v)}`;
// "Transcript of Records, 2 copies" (as Learn says it).
const copiesOf = (x) => `${x.typeLabel}${x.copies > 1 ? `, ${num(x.copies)} copies` : ''}`;
const peso = (n) => `₱${Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
// Learn's rule for the teacher's grading and a student's enrollment request: late once it has waited two weeks
// (public/js/portal/views/home.js and guardian.js, "Waiting more than two weeks").
export const LEARN_LATE_DAYS = 14;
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
  let nextDue = null; // a parent: the children's next activity due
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
        // Late (the Admin panel dashboard's rule): sent before classes of its term began, and classes have begun, so
        // the student goes to class without a confirmed seat. Nothing in the app sets a time limit otherwise.
        const begun = list.filter((e) => { const t = termOf(e.termId); return t?.startDate && t.startDate <= today && ymd(e.createdAt) < t.startDate; });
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
          detail: began ? `from ${plural(students, 'student')}; classes began on ${dayMonth(began)}` : `from ${plural(students, 'student')}${subjects.length ? `, most for ${listWords(subjects.slice(0, 2).map(([c]) => c), 2)}` : ''}`,
          href: '/admin#/enrollment', when: ageWords(age), whenNote: since(sorted[0].createdAt), tone: began ? 'late' : '',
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
                n: ageWords(days(e.createdAt, today)), nNote: since(e.createdAt), tone: begun.includes(e) ? 'late' : '',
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
          href: '/admin#/applicants', when: ageWords(age), whenNote: since(sorted[0].appliedAt || sorted[0].createdAt), tone: '',
          panel: {
            why: `The oldest applied ${age <= 0 ? 'today' : `${ageWords(age)} ago`}.`,
            context: 'Each applicant waits for you to admit or decline the application; once admitted, they get a student number and can sign in.',
            rows: { title: 'Oldest first', items: sorted.slice(0, 5).map((u) => ({ title: u.name, detail: [u.program, u.registrationDetails?.studentType === 'new' ? 'new student' : u.registrationDetails?.studentType].filter(Boolean).join(' · '), n: ageWords(days(u.appliedAt || u.createdAt, today)), nNote: since(u.appliedAt || u.createdAt) })) },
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
          href, when: ageWords(age), whenNote: since(at(sorted[0])), tone: endedOn ? 'late' : '',
          panel: {
            why: endedOn ? `The oldest was ${verb} on ${dayMonth(at(sorted[0]))}, ${ageWords(age)} ago, and its term (${ended.termName}) ended on ${dayMonth(endedOn)}.` : `The oldest was ${verb} ${age <= 0 ? 'today' : `on ${dayMonth(at(sorted[0]))}, ${ageWords(age)} ago`}.`,
            whyLate: Boolean(endedOn),
            context: 'Students see these grades on their record once they are posted.',
            rows: { title: 'Oldest first', items: sorted.slice(0, 5).map((s) => ({ title: `${s.code} ${s.section} · ${s.title}`, detail: [s.termName, `${plural(s.students, 'student')}`, by(s)].filter(Boolean).join(' · '), n: ageWords(days(at(s), today)), nNote: since(at(s)), tone: termOf(s.termId)?.endDate < today ? 'late' : '', href: `/academic/#/grade-sheets/${s.sectionId}` })) },
            action: { label: 'Open Grade sheets', href },
          },
        });
      };
      if (may('grades.approve')) {
        const r = await ask('/api/academic/grade-sheets?status=submitted');
        sheetLine(r?.sheets || [], { id: 'sheets-approve', title: (n) => (n === 1 ? 'Grade sheet to approve' : 'Grade sheets to approve'), at: (s) => s.submittedAt, by: (s) => `from ${s.submittedBy || s.teacher}`, href: '/academic/#/grade-sheets?status=submitted', verb: 'sent' });
        // A change the person asked for is decided by someone else (the Academic dashboard leaves it out too).
        const changes = ((await ask('/api/academic/changes')) || []).filter((c) => c.status === 'pending' && c.requestedById !== user.id);
        if (changes.length) {
          const sorted = oldestFirst(changes, (c) => c.createdAt);
          const age = days(sorted[0].createdAt, today);
          wait.push({
            id: 'changes', group: 'waiting', system: 'Academic', count: changes.length, title: changes.length === 1 ? 'Grade change to decide' : 'Grade changes to decide',
            detail: listWords(sorted.map((c) => `${c.courseCode}${c.kind === 'inc' ? ' (INC completion)' : ''}`)),
            href: '/academic/#/changes', when: ageWords(age), whenNote: since(sorted[0].createdAt), tone: '',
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
            detail: parts.join(', '), href: '/academic/#/requests', when: ageWords(age), whenNote: since(sorted[0].createdAt), tone: '',
            panel: {
              why: `The oldest was asked for ${age <= 0 ? 'today' : `on ${dayMonth(sorted[0].createdAt)}, ${ageWords(age)} ago`}.`,
              context: unpaid.length ? `${plural(unpaid.length, 'more request')} ${unpaid.length === 1 ? 'waits' : 'wait'} for the student to pay at the cashier.` : '',
              rows: { title: 'Oldest first', items: sorted.slice(0, 5).map((x) => ({ title: copiesOf(x), detail: `${x.student?.name || ''} · ${x.refNo}`, n: { ready: 'To release', processing: 'Being prepared', paid: 'Paid' }[x.status], nNote: `${ageWords(days(x.createdAt, today))}, ${since(x.createdAt)}` })) },
              action: { label: 'Open Document requests', href: '/academic/#/requests' },
            },
          });
        }
        if (unpaid.length) {
          const age = days(oldestFirst(unpaid, (x) => x.createdAt)[0].createdAt, today);
          passed.push({ id: 'requests-unpaid', group: 'passed', system: 'Academic', count: unpaid.length, title: unpaid.length === 1 ? 'Document request waiting for payment' : 'Document requests waiting for payment', detail: 'the student pays at the cashier first', href: '/academic/#/requests', when: ageWords(age), whenNote: since(oldestFirst(unpaid, (x) => x.createdAt)[0].createdAt), tone: '' });
        }
        const a = term ? await ask('/api/academic/assessments') : null;
        const enlisted = a?.counts?.enlisted || 0;
        if (enlisted && term?.enrollEnd) {
          const left = days(today, term.enrollEnd);
          wait.push({
            id: 'assess', group: left < 0 ? 'late' : 'waiting', system: 'Academic', count: enlisted, title: enlisted === 1 ? 'Enlisted student to assess' : 'Enlisted students to assess',
            detail: 'fees from the approved fee schedule', href: '/academic/#/assessments?status=enlisted',
            when: left < 0 ? dueWords(left) : `by ${dayMonth(term.enrollEnd)}`, whenNote: left < 0 ? `enrollment closed on ${dayMonth(term.enrollEnd)}` : 'enrollment closes', tone: left < 0 ? 'late' : '',
          });
        }
      }
    }
  });

  // ----- People: requests to decide (the HR dashboard's rule), and the person's own day (My day's items) -----
  await part(async () => {
    if (may('leave.approve')) {
      const list = (await ask('/api/hris/requests?status=pending')) || [];
      if (list.length) {
        // The HR dashboard: a request is late once the leave has begun (or it was escalated), soon within two days;
        // the earliest start first. Its age is the days since it was filed ("asked 3 days ago").
        const start = (r) => r.startDate || r.date;
        const startsIn = (r) => days(today, start(r));
        const toneOf = (r) => (r.kind !== 'merf' && startsIn(r) <= 0 ? 'late' : r.kind !== 'merf' && startsIn(r) <= 2 ? 'soon' : r.waiting?.escalatedAt ? 'late' : '');
        const startWords = (r) => (r.kind === 'merf' ? ageWords(r.waiting?.days || 0) : startsIn(r) < 0 ? `started ${plural(-startsIn(r), 'day')} ago` : startsIn(r) === 0 ? 'starts today' : startsIn(r) === 1 ? 'starts tomorrow' : dueWords(startsIn(r)));
        const asked = (d) => (d <= 0 ? 'asked today' : d === 1 ? 'asked yesterday' : `asked ${plural(d, 'day')} ago`);
        const name = (r) => r.employeeName.split(', ').reverse().join(' ');
        const what = (r) => (r.kind === 'merf' ? 'time correction' : r.typeName.toLowerCase());
        const sorted = list.slice().sort((a, b) => String(start(a)).localeCompare(String(start(b))));
        const late = sorted.filter((r) => toneOf(r) === 'late');
        const first = late[0] || sorted[0];
        const tone = toneOf(first) || (sorted.some((r) => toneOf(r) === 'soon') ? 'soon' : '');
        wait.push({
          id: 'leave', group: late.length ? 'late' : 'waiting', system: 'People', count: list.length, title: list.length === 1 ? 'Request to decide' : 'Requests to decide',
          detail: listWords(sorted.map((r) => `${what(r)} for ${name(r)}`), 2),
          href: '/hris/#/leave?tab=requests', when: startWords(first), whenNote: asked(first.waiting?.days || 0), tone,
          panel: {
            why: late.length ? `${late.length === 1 ? 'One request is' : `${num(late.length)} requests are`} for leave that has already begun${late.some((r) => r.waiting?.escalatedAt) ? ' or was escalated for waiting' : ''}, and still waiting for a decision.` : `The first leave ${startWords(first)}.`,
            whyLate: Boolean(late.length),
            context: 'Approving or returning a request is done in People, with the leave balance beside it.',
            rows: { title: 'Earliest first', items: sorted.slice(0, 5).map((r) => ({ title: name(r), detail: `${r.kind === 'merf' ? 'Time correction' : r.typeName} · ${start(r) === (r.endDate || start(r)) ? dayMonth(start(r)) : `${dayMonth(start(r))} to ${dayMonth(r.endDate)}`}${r.days ? ` · ${plural(r.days, 'day')}` : ''}`, n: startWords(r), nNote: asked(r.waiting?.days || 0), tone: toneOf(r), href: may('hris.dashboard') ? `/hris/#/dashboard?open=req-${r.id}` : '' })) },
            action: { label: 'Decide in People', href: '/hris/#/leave?tab=requests' },
          },
        });
      }
    }
  });
  await part(async () => {
    if (user.employeeId && !['student', 'guardian', 'applicant'].includes(user.role)) {
      // My day (GET /api/hris/me/day, server/hris-dashboard.js myDay): the same items, read the same way.
      const day = await ask('/api/hris/me/day');
      if (!day) return;
      // Costing you pay: the work days with no attendance record (My day's red group). One day reads as on My day
      // and opens My day's side sheet; several are one line whose side sheet lists them, each opening its own.
      const none = day.noRecord || [];
      const ago = (d) => (d === 1 ? 'yesterday' : `${plural(d, 'day')} ago`);
      const cost = (x) => (x.payslip ? `−${peso(x.payslip.deducted)}` : '1 day');
      const lost = none.reduce((a, x) => a + (x.payslip?.deducted || 0), 0);
      if (none.length === 1) {
        const x = none[0];
        wait.push({
          id: `norec-${x.date}`, group: 'pay', system: 'People', count: 1, title: `${weekdayMonth(x.date)} has no attendance record`,
          detail: x.payslip ? `${cost(x)} on your ${dayMonth(x.payslip.payDate)} payslip, as an absence without pay; file leave or ask HR to correct it` : 'an absence without pay unless you file leave for it or HR corrects it',
          href: `/hris/#/me?open=norec-${x.date}`, when: ago(x.daysAgo), whenNote: '', tone: 'late',
        });
      } else if (none.length) {
        const sorted = none.slice().sort((a, b) => a.date.localeCompare(b.date));
        wait.push({
          id: 'norec', group: 'pay', system: 'People', count: none.length, title: 'Work days with no attendance record',
          detail: `${listWords(sorted.map((x) => weekdayMonth(x.date)), 3)}${lost ? ` · −${peso(lost)} on your payslip` : ''}`,
          href: '/hris/#/me', when: ago(sorted[0].daysAgo), whenNote: 'the first', tone: 'late',
          panel: {
            why: `Each counts as an absence without pay${lost ? `: −${peso(lost)} so far` : ''}, unless you file leave for it or HR corrects the record.`, whyLate: true,
            context: 'On My day, each day says what to file.',
            rows: { title: 'Oldest first', items: sorted.map((x) => ({ title: `${weekdayMonth(x.date)}`, detail: x.payslip ? `on your ${dayMonth(x.payslip.payDate)} payslip` : 'not yet on a payslip', n: cost(x), nNote: ago(x.daysAgo), tone: 'late', href: `/hris/#/me?open=norec-${x.date}` })) },
            action: { label: 'Open My day', href: '/hris/#/me' },
          },
        });
      }
      // Your requests: returned to you (yours to correct, My day's red line), or with HR (passed on).
      const reqTitle = (r) => `Your ${r.kind === 'merf' ? 'time correction' : r.typeName.replace(/ \(.*\)$/, '').toLowerCase()}, ${r.startDate === r.endDate ? weekdayMonth(r.startDate) : `${dayMonth(r.startDate)} to ${dayMonth(r.endDate)}`}`;
      for (const r of (day.pending || []).filter((x) => x.status === 'returned')) {
        wait.push({ id: `req-${r.id}`, group: 'late', system: 'People', count: 1, title: reqTitle(r), detail: 'returned to you: correct it and send it again, or withdraw it', href: `/hris/#/me?open=req-${r.id}`, when: 'returned', whenNote: r.decidedOn ? `on ${dayMonth(r.decidedOn)}` : '', tone: 'late' });
      }
      for (const r of (day.pending || []).filter((x) => x.status === 'pending')) {
        passed.push({ id: `req-${r.id}`, group: 'passed', system: 'People', count: 1, title: reqTitle(r), detail: r.filedOn ? `filed on ${dayMonth(r.filedOn)}, waiting for HR` : 'waiting for HR', href: `/hris/#/me?open=req-${r.id}`, when: r.waitingDays ? ageWords(r.waitingDays) : 'today', whenNote: 'with HR', tone: '' });
      }
      // Applicants to rate on a selection board the person sits on (My day's "Applicants to rate").
      const board = await ask('/api/hris/assess');
      for (const o of (board?.openings || []).filter((x) => x.status !== 'closed' && x.toDo)) {
        const left = o.closingDate ? days(today, o.closingDate) : null;
        wait.push({
          id: `rate-${o.id}`, group: 'due', system: 'People', count: o.toDo, title: o.toDo === 1 ? 'Applicant to rate' : 'Applicants to rate',
          detail: `you are on the selection board for ${o.title}${o.office ? `, ${o.office}` : ''}`, href: `/hris/#/assess/${o.id}`,
          when: o.closingDate ? `closes ${dayMonth(o.closingDate)}` : '', whenNote: left != null ? dueWords(left) : '', tone: left != null && left <= 3 ? 'soon' : '',
        });
      }
    }
  });

  // ----- Finance: vouchers, purchase requests, collections to deposit -----
  await part(async () => {
    if (may('finance.view')) {
      // The Finance dashboard's own lines (server/finance-dashboard.js) say how long each document has been with the
      // person's office and whether it is past the routing limit; the home reads its age and lateness from there.
      const fin = (await ask('/api/finance/dashboard').catch(() => null))?.day || null; // without it, ages by date
      const limitDays = fin?.limitDays ?? null;
      const finItem = new Map(); // document id → the Finance dashboard's line for it
      for (const it of fin?.sheet?.items || []) finItem.set(String(it.id).slice(-36), it);
      const ageIn = (it) => (it?.days != null && limitDays != null ? it.days + limitDays : null); // days with the office
      const steps = [['finance.accounts', (x) => x.status === 'draft' && x.submitted, 'to certify'], ['finance.approve', (x) => x.status === 'certified', 'to approve'], ['finance.disburse', (x) => x.status === 'approved', 'to pay']].filter(([p]) => may(p));
      // One Finance line for a list of documents: late when any is past the limit; the age of the one held longest.
      const finLine = (docs) => {
        const known = docs.map((x) => finItem.get(x.id)).filter(Boolean);
        const held = known.slice().sort((a, b) => (ageIn(b) ?? 0) - (ageIn(a) ?? 0))[0] || null;
        const late = known.filter((it) => it.tone === 'late');
        return { held, late, when: held?.when || '', whenNote: held ? (late.length ? `past the ${limitDays}-day limit` : 'with you') : '' };
      };
      if (steps.length) {
        const dvs = (await ask('/api/finance/dvs?status=open&limit=10000')) || [];
        const mine = dvs.filter((x) => steps.some(([, is]) => is(x)));
        if (mine.length) {
          const sorted = oldestFirst(mine, (x) => x.date || x.createdAt);
          const age = days(sorted[0].date || sorted[0].createdAt, today);
          const verbs = steps.filter(([, is]) => mine.some(is)).map(([, , v]) => v);
          const f = finLine(mine);
          wait.push({
            id: 'vouchers', group: f.late.length ? 'late' : 'waiting', system: 'Finance', count: mine.length, title: `${mine.length === 1 ? 'Voucher' : 'Vouchers'} ${listWords(verbs)}`,
            detail: `${peso(mine.reduce((a, x) => a + (Number(x.net) || 0), 0))} net${mine.length <= 2 ? `, to ${listWords(mine.map((x) => x.payee?.name))}` : ''}`,
            href: '/finance/#/dvs', when: f.held ? f.when : ageWords(age), whenNote: f.held ? f.whenNote : since(sorted[0].date || sorted[0].createdAt), tone: f.late.length ? 'late' : '',
            panel: {
              why: f.late.length ? `${f.late.length === 1 ? 'One voucher has' : `${num(f.late.length)} vouchers have`} been with you longer than the ${limitDays}-day limit.` : f.held ? `The one held longest has been with you ${f.held.when}${limitDays != null ? `, of the ${limitDays}-day limit` : ''}.` : `The oldest is dated ${dayMonth(sorted[0].date)}, ${ageWords(age)} ago.`,
              whyLate: Boolean(f.late.length),
              context: 'Each voucher opens in Finance with its supporting documents and the step that is yours.',
              rows: { title: 'Oldest first', items: sorted.slice(0, 5).map((x) => ({ title: x.payee?.name || 'Payee', detail: `${x.no || 'No number yet'} · ${String(x.particulars || '').slice(0, 80)}`, n: peso(x.net), nNote: [steps.find(([, is]) => is(x))?.[2], finItem.get(x.id)?.when].filter(Boolean).join(', '), tone: finItem.get(x.id)?.tone === 'late' ? 'late' : '', href: `/finance/#/dvs/${x.id}` })) },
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
          const f = finLine(prs);
          wait.push({ id: 'prs', group: f.late.length ? 'late' : 'waiting', system: 'Finance', count: prs.length, title: prs.length === 1 ? 'Purchase request to approve' : 'Purchase requests to approve', detail: prs.length === 1 ? `${sorted[0].purpose}, ${peso(sorted[0].total)}` : `${peso(prs.reduce((a, x) => a + (Number(x.total) || 0), 0))} in all`, href: prs.length === 1 ? `/finance/#/prs/${sorted[0].id}` : '/finance/#/prs', when: f.held ? f.when : ageWords(age), whenNote: f.held ? f.whenNote : since(sorted[0].date || sorted[0].createdAt), tone: f.late.length ? 'late' : '' });
        }
      }
      if (may('finance.collect')) {
        const rcds = ((await ask('/api/finance/rcds')) || []).filter((r) => !r.deposit && (!r.collectorId || r.collectorId === user.id || user.role === 'admin'));
        if (rcds.length) {
          // The Finance dashboard's rule: deposited intact within the setting's days of the report; due today is late.
          const sorted = oldestFirst(rcds, (r) => r.date);
          const by = addDays(sorted[0].date, depositDays);
          const left = days(today, by);
          wait.push({
            id: 'deposit', group: left <= 0 ? 'late' : 'waiting', system: 'Finance', count: rcds.length, title: rcds.length === 1 ? 'Collection report to deposit' : 'Collection reports to deposit',
            detail: `${peso(rcds.reduce((a, r) => a + (Number(r.total) || 0), 0))}${rcds.length === 1 ? `, report ${sorted[0].no}` : ''} · deposited intact ${depositDays === 1 ? 'by the next day' : `within ${plural(depositDays, 'day')}`}`,
            href: rcds.length === 1 ? `/finance/#/rcds/${sorted[0].id}` : '/finance/#/rcds',
            when: left < 0 ? `${plural(-left, 'day')} late` : left === 0 ? 'due today' : `due ${dayMonth(by)}`,
            whenNote: left < 0 ? `due ${dayMonth(by)}` : '', tone: left <= 0 ? 'late' : 'soon',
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
        wait.push({ id: 'received', group: age <= 2 ? 'new' : 'waiting', system: 'Documents', count: got.length, title: got.length === 1 ? 'File received, not reviewed' : 'Files received, not reviewed', detail: 'sent through your upload links', href: '/documents/#/received', when: age <= 2 ? '' : ageWords(age), whenNote: age <= 2 ? '' : since(sorted[0].createdAt), tone: '' });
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
      // Learn's home: each activity's oldest submission waiting ("since"), late after two weeks.
      const h = await ask('/api/home');
      const items = (h?.toGrade || []).filter((a) => a.waiting > 0);
      const n = items.reduce((a, x) => a + x.waiting, 0);
      if (n) {
        const oldest = items.filter((a) => a.since).sort((a, b) => String(a.since).localeCompare(String(b.since)))[0] || null;
        const age = oldest ? days(oldest.since, today) : null;
        const late = age != null && age >= LEARN_LATE_DAYS;
        wait.push({
          id: 'grade', group: late ? 'late' : 'waiting', system: 'Learn', count: n, title: n === 1 ? 'Submission to grade' : 'Submissions to grade',
          detail: listWords(items.sort((a, b) => b.waiting - a.waiting).map((a) => `${a.title} (${a.class?.course?.code || ''})`), 2),
          href: '/lms/#/home', when: age == null ? '' : ageWords(age), whenNote: age == null ? '' : since(oldest.since), tone: late ? 'late' : '',
          panel: {
            why: age == null ? `${plural(n, 'submission')} ${n === 1 ? 'waits' : 'wait'} for your grade.` : `The oldest, for ${oldest.title}, was handed in ${age <= 0 ? 'today' : `on ${dayMonth(oldest.since)}, ${ageWords(age)} ago`}.${late ? ' Learn counts work waiting more than two weeks as late.' : ''}`,
            whyLate: late,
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
          href: `/lms/#/classes/${first.sectionId}`, when: left == null ? '' : left === 0 ? 'due today' : dueWords(left), whenNote: left == null || left === 0 ? '' : `${first.kind === 'quiz' ? 'closes' : 'due'} ${dayMonth(first.dueAt)}`, tone: late.length ? 'late' : left != null && left <= 2 ? 'soon' : '',
          panel: {
            why: late.length ? `${late.length === 1 ? 'One is' : `${num(late.length)} are`} due today or past the due date.` : left == null ? `${plural(list.length, 'activity', 'activities')} to do.` : `The first ${first.kind === 'quiz' ? 'closes' : 'is due'} ${dueWords(left)}.`,
            whyLate: Boolean(late.length),
            context: [c && `${c.code} · ${c.title}`, first.class?.teacher?.name].filter(Boolean).join(' · '),
            rows: { title: 'In order', items: sorted.map((a) => ({ title: a.title, detail: [a.kind === 'quiz' ? 'Quiz' : 'Task', a.points ? `${num(a.points)} points` : ''].filter(Boolean).join(' · '), n: a.dueAt ? (days(today, a.dueAt) === 0 ? 'due today' : dueWords(days(today, a.dueAt))) : 'no due date', nNote: a.dueAt ? `${dayMonth(a.dueAt)}, ${timeWords(a.dueAt.slice(11, 16))}` : '', tone: a.overdue || (a.dueAt && days(today, a.dueAt) <= 0) ? 'late' : '', href: `/lms/#/${a.kind === 'quiz' ? 'quizzes' : 'assignments'}/${a.id}` })) },
            action: { label: 'Open the class', href: `/lms/#/classes/${first.sectionId}` },
          },
        });
      }
      // Document requests: one to pay is the student's own work; the rest is with the school.
      const reqs = (await ask('/api/academic/my/requests')) || [];
      for (const x of reqs.filter((r) => r.status === 'requested' && r.order?.status === 'open')) {
        wait.push({ id: `pay-${x.id}`, group: 'waiting', system: 'Finance', count: 1, title: `Pay ${peso(x.order.total)} for your ${copiesOf(x)}`, detail: `at the cashier, order of payment ${x.order.no}; the registrar prepares it once it is paid`, href: '/academic/#/me/requests', when: ageWords(days(x.createdAt, today)), whenNote: 'since you asked', tone: '' });
      }
      for (const x of reqs.filter((r) => r.status === 'ready')) {
        wait.push({ id: `claim-${x.id}`, group: 'waiting', system: 'Academic', count: 1, title: `Claim your ${copiesOf(x)}`, detail: `ready at the registrar's office, ${x.refNo}`, href: '/academic/#/me/requests', when: '', whenNote: '', tone: '' });
      }
      for (const x of reqs.filter((r) => ['paid', 'processing'].includes(r.status))) {
        passed.push({ id: `req-${x.id}`, group: 'passed', system: 'Academic', count: 1, title: `Your ${copiesOf(x)}`, detail: 'the registrar is preparing it', href: '/academic/#/me/requests', when: ageWords(days(x.createdAt, today)), whenNote: 'since you asked', tone: '' });
      }
      const pending = h?.requests || [];
      if (pending.length) {
        const sorted = oldestFirst(pending, (e) => e.createdAt);
        // Learn's rule: a request with the registrar for two weeks or more is late (red), though still not the student's work.
        const age = days(sorted[0].createdAt, today);
        passed.push({ id: 'my-enrollment', group: 'passed', system: 'Learn', count: pending.length, title: pending.length === 1 ? `Your request for ${sorted[0].section?.course?.code || 'a class'}` : 'Your enrollment requests', detail: pending.length === 1 ? 'with the registrar; you get a notification once it is decided' : `${listWords(sorted.map((e) => e.section?.course?.code))}, with the registrar`, href: '/lms/#/enroll/mine', when: ageWords(age), whenNote: 'since you asked', tone: age >= LEARN_LATE_DAYS ? 'late' : '' });
      }
    }
  });
  await part(async () => {
    if (user.role === 'guardian') {
      // The parent's Learn home (GET /api/guardian/home, public/js/portal/views/guardian.js), read the same way:
      // each part only as far as that child's link shares it.
      const g = await ask('/api/guardian/home');
      for (const c of g?.children || []) {
        const sid = c.student.id;
        const who = c.student.name.split(' ')[0];
        const label = (s) => `${s.course.code} ${s.name}`;
        const acts = (c.activities || []).flatMap((k) => k.items.map((a) => ({ ...a, cls: k.class })));
        children.push({
          id: sid, name: c.student.name, program: [c.student.program?.code, c.student.yearLevel].filter(Boolean).join(' '), relationship: c.relationship || '',
          average: c.grades?.average ?? null, attendance: c.attendance?.rate ?? null, classes: c.enrollment?.classes ?? null, due: c.activities ? acts.filter((a) => a.state === 'due').length : null,
        });
        // Requests to enroll: with the registrar; late after two weeks (Learn's rule).
        for (const r of c.enrollment?.requests || []) {
          const age = days(r.createdAt, today);
          const late = age >= LEARN_LATE_DAYS;
          const item = {
            id: `child-req-${r.id}`, system: who, count: 1, title: `${who}\u2019s request to enroll in ${label(r.section)}`,
            detail: `${r.section.course.title} · ${r.status === 'waitlisted' ? `number ${r.position} on the waitlist` : 'still with the registrar'}`,
            href: `/lms/#/children/${sid}/enrollment`, when: ageWords(age), whenNote: since(r.createdAt), tone: late ? 'late' : '',
          };
          if (late) wait.push({ ...item, group: 'late' });
          else passed.push({ ...item, group: 'passed' });
        }
        for (const k of c.activities || []) {
          // Past the due date and not handed in (late), and due in the next week.
          const late = k.items.filter((a) => a.state === 'missing' || a.state === 'overdue');
          if (late.length) {
            const worst = late[0];
            wait.push({
              id: `child-late-${sid}-${k.class.id}`, group: 'late', system: who, count: late.length, title: late.length === 1 ? 'Activity past the due date' : 'Activities past the due date',
              detail: `${label(k.class)} · ${listWords(late.map((a) => a.title), 2)} · ${late.some((a) => a.state === 'overdue') ? 'late work is still accepted' : 'not handed in'}`,
              href: `/lms/#/children/${sid}/activities`, when: `${plural(days(worst.dueAt, today), 'day')} late`, whenNote: `was due ${dayMonth(worst.dueAt)}`, tone: 'late',
            });
          }
          const due = k.items.filter((a) => a.state === 'due' && a.dueAt && days(today, a.dueAt) <= 7);
          if (due.length) {
            const left = days(today, due[0].dueAt);
            wait.push({
              id: `child-due-${sid}-${k.class.id}`, group: left <= 0 ? 'late' : 'due', system: who, count: due.length, title: due.length === 1 ? 'Activity to hand in' : 'Activities to hand in',
              detail: `${label(k.class)} · ${listWords(due.map((a) => a.title), 2)}`,
              href: `/lms/#/children/${sid}/activities`, when: left <= 0 ? 'due today' : dueWords(left), whenNote: left <= 0 ? '' : `${due[0].kind === 'quiz' ? 'closes' : 'due'} ${dayMonth(due[0].dueAt)}`, tone: left <= 0 ? 'late' : '',
            });
          }
        }
        // Below the passing grade in a class (Learn's "Behind in class"; no rule makes it late).
        for (const r of c.grades?.classes || []) {
          if (r.percent != null && r.percent < g.passingGrade) {
            wait.push({ id: `child-low-${sid}-${r.class.id}`, group: 'waiting', system: who, count: 1, fig: `${r.percent}%`, title: `Below the passing ${g.passingGrade}%`, detail: `${label(r.class)} · running grade on ${r.scored} of ${r.total} activities`, href: `/lms/#/children/${sid}/grades`, when: '', whenNote: '', tone: '' });
          }
        }
        // Absences: late from the school's alert (Learn's rule); fewer are only good to know, on Learn.
        if (c.attendance && c.attendance.absent >= (g.absenceAlert || 3)) {
          const marks = c.attendance.classes.flatMap((k) => k.days.filter((x) => x.status === 'absent'));
          const last = marks.map((x) => x.date).sort().at(-1);
          const ago = last ? days(last, today) : null;
          wait.push({
            id: `child-absent-${sid}`, group: 'late', system: who, count: c.attendance.absent, title: c.attendance.absent === 1 ? 'Absence from class' : 'Absences from class',
            detail: `this term; the school alerts parents from ${plural(g.absenceAlert || 3, 'absence')}`, href: `/lms/#/children/${sid}/attendance`,
            when: ago == null ? '' : ago <= 0 ? 'today' : ago === 1 ? 'yesterday' : `${plural(ago, 'day')} ago`, whenNote: last ? `the last, on ${dayMonth(last)}` : '', tone: 'late',
          });
        }
      }
      // For the empty sheet: the children's next activity due, past the week the sheet shows.
      const next = (g?.children || []).flatMap((c) => (c.activities || []).flatMap((k) => k.items.filter((a) => a.state === 'due' && a.dueAt && days(today, a.dueAt) >= 0).map((a) => ({ title: a.title, who: c.student.name.split(' ')[0], dueAt: a.dueAt, kind: a.kind }))))
        .sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0];
      if (next) nextDue = { title: next.title, child: next.who, date: ymd(next.dueAt), when: days(today, next.dueAt) === 0 ? 'today' : dueWords(days(today, next.dueAt)), verb: next.kind === 'quiz' ? 'closes' : 'is due' };
    }
  });

  const order = { late: 0, pay: 1, due: 2, waiting: 3, new: 4 };
  wait.sort((a, b) => order[a.group] - order[b.group]);
  return user.role === 'guardian' ? { wait, passed, children, next: nextDue } : { wait, passed };
}

function addDays(v, n) {
  const t = new Date(`${ymd(v)}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

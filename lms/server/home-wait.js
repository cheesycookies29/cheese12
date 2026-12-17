// The ATLAS home's day sheet ("Waiting for you"): every queue this person has in any system, in one list,
// grouped by time (late, costing pay, due, waiting, last month's closing, new), each with its count, where it lives, and how long the oldest
// has waited. Worked out through each system's own routes, as the person (ask = ctx.invoke), so every permission and
// campus rule applies unchanged. A source that refuses is not the person's (left out); one that fails is named in
// unread, so the sheet never says "Nothing waits for you" over it.
//
// Every line a module's dashboard shows as late, due or waiting is here, taken from the module's own lines: Finance's
// sheet (day.sheet.items), the Admin panel's (admin.js adminSheet), Academic's (academic.js academicSheet), HR's and
// payroll's (hris-dashboard.js hrSheet, payrollSheet). Learn's and My day's lines are read from their routes below
// by the same rules and words. So an item reads the same here as on its own dashboard: the same figure, tone, caption,
// age and note ("since 30 September").
//
// An item: { id, group: 'late' | 'pay' | 'due' | 'waiting' | 'close' | 'new', caption?, system, count, fig?, title,
//   detail, href, when, whenNote, tone, said?, panel?: { why, whyLate, context, bars?: { title, items: [{ label, detail, value }] }, rows?: { title,
//   items: [{ title, detail, n, nNote, tone, href }] }, action: { label, href } } } (bars.more: what the bars leave out)
// count: the decisions in the line, which the sheet's "N items" adds up; fig: what the margin shows where it is not
// the count. A grade sheet of 63 students is one decision (count 1, fig 63); a roll of 40 students is one roll; 57
// enrollment requests are 57 decisions (count 57). A parent's lines are one thing to look at each.
// caption: the module's own caption for its group, where it states a rule ("Late: waiting more than two weeks",
// "To close November"); the home shows those lines under it. fig: the module's figure where it is not the count
// (an amount, "4 accounts", 63 students' grades).
// passed: work that is not yet the person's (with the school, with HR): same shape, shown under a rule, quiet.
// next (a parent): the children's next activity due, for the empty sheet ("Nothing waits for you").

import { adminSheet } from './admin.js';
import { academicSheet } from './academic.js';
import { hrSheet, payrollSheet, isPayrollDesk } from './hris-dashboard.js';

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
// One rule for due dates on every dashboard (public/js/dash.js dueTone): due today or past is late (red), due within
// SOON_DAYS is soon (amber), later is plain. Amber never means "old".
export const SOON_DAYS = 7;
export const dueTone = (d) => (d == null || Number.isNaN(d) ? '' : d <= 0 ? 'late' : d <= SOON_DAYS ? 'soon' : '');
// "23 November" (the dashboards write months in full); "23 Nov" only when asked for.
export const dayMonth = (v, short = false) => {
  const [, m, d] = ymd(v).split('-').map(Number);
  return m ? `${d} ${short ? MONTHS[m - 1].slice(0, 3) : MONTHS[m - 1]}` : '';
};
const weekdayMonth = (v) => (ymd(v) ? `${WEEKDAYS[new Date(`${ymd(v)}T00:00:00Z`).getUTCDay()]} ${dayMonth(v)}` : '');
// "9:00 to 10:30 AM", "11:00 AM to 1:00 PM" (Learn's timeRange).
const timeRange = (a, b) => {
  const [x, y] = [timeWords(a), timeWords(b)];
  return x.slice(-2) === y.slice(-2) ? `${x.slice(0, -3)} to ${y}` : `${x} to ${y}`;
};
// "today", "yesterday", "on Tuesday" (within the week), "on Tuesday 8 December" (Learn's dayWord).
const dayWord = (from, v) => {
  const n = days(from, v);
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n === -1) return 'yesterday';
  if (Math.abs(n) < 7) return `on ${WEEKDAYS[new Date(`${ymd(v)}T00:00:00Z`).getUTCDay()]}`;
  return `on ${weekdayMonth(v)}`;
};
// "since 30 September": what an age counts from.
const since = (v) => `since ${dayMonth(v)}`;
// "Transcript of Records, 2 copies" (as Learn says it).
const copiesOf = (x) => `${x.typeLabel}${x.copies > 1 ? `, ${num(x.copies)} copies` : ''}`;
const peso = (n) => `₱${Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
// Learn's rule for the teacher's grading and a student's enrollment request: late once it has waited two weeks
// (public/js/portal/views/home.js: the caption "Late: waiting more than two weeks"; a request's "more than two weeks").
export const LEARN_LATE_DAYS = 14;
// "A, B and C"; past max: "A, B and 3 more".
export function listWords(items, max = 3) {
  const list = [...new Set(items.filter(Boolean))];
  if (list.length <= 1) return list[0] || '';
  if (list.length > max) return `${list.slice(0, max - 1).join(', ')} and ${list.length - max + 1} more`;
  return `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
}
const oldestFirst = (list, at) => list.slice().sort((a, b) => String(at(a)).localeCompare(String(at(b))));

export async function homeWait(user, { ask, may, data, today, reminders = { remindDays: 3 }, depositDays = 1 }) {
  const wait = [];
  const passed = [];
  const children = []; // a parent's children, for the home's "Your children" (as far as each link allows)
  let nextDue = null; // a parent: the children's next activity due
  const d = data;
  const term = d.terms?.find((t) => t.id === d.settings?.currentTermId) || null;
  const termOf = (id) => d.terms?.find((t) => t.id === id) || null;
  // "Tuesday" within the week, "Tuesday 22 December" further (Learn's dueDay), for a date to come ("closes Tuesday");
  // a past date is said in full ("was due 16 December").
  const dueDay = (v) => dayWord(today, v).replace(/^on /, '');
  // One module that cannot be read (its route failed, a record of an unexpected shape) leaves its lines out, is
  // logged with its name, and is named on the sheet ("People could not be read just now"), never said to be empty.
  // A route that refuses (401, 403, 404) is not the person's: its lines are left out and nothing is said.
  const unread = [];
  const failed = (name, err) => {
    console.error(`ATLAS home: ${name} could not be read for ${user.username || user.id || 'an account'}:`, err?.stack || err);
    if (!unread.includes(name)) unread.push(name);
  };
  const part = async (name, fn) => {
    try {
      await fn();
    } catch (err) {
      if (err?.status && err.status < 500) return;
      failed(name, err);
    }
  };
  // Each record or line on its own: one that cannot be read leaves out only itself (and its module is named).
  const each = (name, list, fn) => {
    for (const x of list || []) {
      try {
        fn(x);
      } catch (err) {
        failed(name, err);
      }
    }
  };
  // The administrator's account (every permission) sees System work here; each office's own queue stays on that
  // office's dashboard, which the account can still open. Its own files and its own day (if it is an employee) stay.
  const system = user.role === 'admin';
  // A module's own line (server/admin.js adminSheet, academic.js academicSheet, hris-dashboard.js hrSheet and
  // payrollSheet), as the home shows it: the module's figure, count, words and tone; it opens the module's side sheet
  // where the dashboard has one, else the module's page.
  const moduleItem = (l, { system: name, base, dashboard, group, caption = '' }) => ({
    id: `${name.toLowerCase().replace(/[^a-z]+/g, '-')}-${l.id}`, group, caption, system: name, count: l.count ?? 1, fig: l.fig, title: l.title, detail: l.detail,
    href: l.opens ? `${dashboard}?open=${l.opens}` : `${base}${l.href || '#/dashboard'}`, when: l.when || '', whenNote: l.whenNote || '', tone: l.tone || '', ...(l.said != null ? { said: l.said } : {}),
  });

  // ----- Admin panel: the office's queues (enrollment requests, waitlists, applicants, students in no section,
  // sections without a teacher): the Admin panel dashboard's own lines (server/admin.js adminSheet) -----
  await part('Admin panel', async () => {
    if (system || !may('dashboard')) return;
    const d = await ask('/api/admin/dashboard');
    if (!d) return;
    each('Admin panel', adminSheet(d, { can: may }), (l) => wait.push(moduleItem(l, { system: 'Admin panel', base: '/admin', dashboard: '/admin#/dashboard', group: l.bucket })));
  });

  // ----- Academic: grade sheets, grade changes, old records, document requests, assessments, curricula: Academic's
  // own lines (server/academic.js academicSheet), with its captions -----
  await part('Academic', async () => {
    if (system || !may('academic.view') || !(may('grades.approve') || may('academic.records') || may('academic.curricula'))) return;
    const d = await ask('/api/academic/dashboard');
    if (!d) return;
    each('Academic', academicSheet(d, { userId: user.id, role: user.role, can: may }), (l) => {
      if (l.bucket === 'passed') passed.push(moduleItem(l, { system: 'Academic', base: '/academic/', dashboard: '/academic/#/dashboard', group: 'passed' }));
      else wait.push(moduleItem(l, { system: 'Academic', base: '/academic/', dashboard: '/academic/#/dashboard', group: l.bucket === 'finish' ? 'waiting' : l.bucket, caption: l.caption }));
    });
  });

  // ----- People: the HR dashboard's lines (requests to decide, due dates past, clearances, applicants, learning and
  // development), or the payroll dashboard's for the payroll desk (server/hris-dashboard.js hrSheet, payrollSheet) -----
  await part('People', async () => {
    if (system || !may('hris.dashboard')) return;
    const desk = isPayrollDesk(may);
    const d = await ask(desk ? '/api/hris/payroll/dashboard' : '/api/hris/dashboard');
    if (!d) return;
    const lines = desk ? payrollSheet(d) : hrSheet(d, { employeeId: user.employeeId || null });
    each('People', lines, (l) => (l.bucket === 'passed' ? passed : wait).push(moduleItem(l, { system: 'People', base: '/hris/', dashboard: '/hris/#/dashboard', group: l.bucket })));
  });
  await part('People', async () => {
    if (user.employeeId && !['student', 'guardian', 'applicant'].includes(user.role)) {
      // My day (GET /api/hris/me/day, server/hris-dashboard.js myDay): the same items, read the same way.
      const day = await ask('/api/hris/me/day');
      if (!day) return;
      // Costing you pay: the work days with no attendance record (My day's red group). One day reads as on My day
      // and opens My day's side sheet; several are one line whose side sheet lists them, each opening its own.
      const none = day.noRecord || [];
      const cost = (x) => (x.payslip ? `−${peso(x.payslip.deducted)}` : '1 day');
      const lost = none.reduce((a, x) => a + (x.payslip?.deducted || 0), 0);
      if (none.length === 1) {
        const x = none[0];
        wait.push({
          id: `norec-${x.date}`, group: 'pay', system: 'People', count: 1, title: `${weekdayMonth(x.date)} has no attendance record`,
          detail: x.payslip ? `${cost(x)} on your ${dayMonth(x.payslip.payDate)} payslip, as an absence without pay; file leave or ask HR to correct it` : 'an absence without pay unless you file leave for it or HR corrects it',
          href: `/hris/#/me?open=norec-${x.date}`, when: ageWords(x.daysAgo), whenNote: since(x.date), tone: 'late',
        });
      } else if (none.length) {
        const sorted = none.slice().sort((a, b) => a.date.localeCompare(b.date));
        wait.push({
          id: 'norec', group: 'pay', system: 'People', count: none.length, title: 'Work days with no attendance record',
          detail: `${listWords(sorted.map((x) => weekdayMonth(x.date)), 3)}${lost ? ` · −${peso(lost)} on your payslip` : ''}`,
          href: '/hris/#/me', when: ageWords(sorted[0].daysAgo), whenNote: since(sorted[0].date), tone: 'late',
          panel: {
            why: `Each counts as an absence without pay${lost ? `: −${peso(lost)} so far` : ''}, unless you file leave for it or HR corrects the record.`, whyLate: true,
            context: 'On My day, each day says what to file.',
            rows: { title: 'Oldest first', items: sorted.map((x) => ({ title: `${weekdayMonth(x.date)}`, detail: x.payslip ? `on your ${dayMonth(x.payslip.payDate)} payslip` : 'not yet on a payslip', n: cost(x), nNote: `${ageWords(x.daysAgo)}, ${since(x.date)}`, tone: 'late', href: `/hris/#/me?open=norec-${x.date}` })) },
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
        passed.push({ id: `req-${r.id}`, group: 'passed', system: 'People', count: 1, title: reqTitle(r), detail: 'waiting for HR to decide', href: `/hris/#/me?open=req-${r.id}`, when: r.waitingDays ? ageWords(r.waitingDays) : 'today', whenNote: r.filedOn ? `filed ${dayMonth(r.filedOn)}` : '', tone: '' });
      }
      // Applicants to rate on a selection board the person sits on (My day's "Applicants to rate").
      const board = await ask('/api/hris/assess');
      for (const o of (board?.openings || []).filter((x) => x.status !== 'closed' && x.toDo)) {
        const left = o.closingDate ? days(today, o.closingDate) : null;
        wait.push({
          id: `rate-${o.id}`, group: 'due', system: 'People', count: o.toDo, title: o.toDo === 1 ? 'Applicant to rate' : 'Applicants to rate',
          detail: `you are on the selection board for ${o.title}${o.office ? `, ${o.office}` : ''}`, href: `/hris/#/assess/${o.id}`,
          when: left == null ? '' : left < 0 ? ageWords(-left) : dueWords(left), whenNote: o.closingDate ? `${left < 0 ? 'closed' : 'closes'} ${dayMonth(o.closingDate)}` : '', tone: dueTone(left),
        });
      }
    }
  });

  // ----- Finance: every line of the Finance dashboard's sheet (server/finance-dashboard.js), as Finance says it -----
  // Finance follows the person's offices, leaves out what they prepared, certified or requested (another person
  // decides it), and says how long each document has been with the office and whether it is past the routing limit.
  // Its captions come with it ("Past the 3-day limit", "Today", "To certify", "To close November").
  await part('Finance', async () => {
    if (system || !may('finance.view')) return;
    const fin = (await ask('/api/finance/dashboard'))?.day || null;
    if (!fin) return;
    const caps = fin.sheet?.caps || {};
    // The home's groups: late, due (Finance's "Today"), waiting (with plans above their allocation), close.
    const GROUP = { late: 'late', today: 'due', waiting: 'waiting', plans: 'waiting', close: 'close' };
    const PLAIN = { late: 'Late', today: 'Due', waiting: 'Waiting' };
    // The decisions in a line: one document each; a line of several orders, requisitions or quotations, each one.
    const decisions = (it) => (['orders', 'ris', 'rfq'].includes(it.kind) ? Number(String(it.fig || '').replace(/,/g, '').match(/^\d+/)?.[0]) || 1 : 1);
    each('Finance', fin.sheet?.items || [], (it) => {
      const cap = caps[it.bucket] || '';
      wait.push({
        id: `fin-${it.id}`, group: GROUP[it.bucket] || 'waiting', caption: cap && cap !== PLAIN[it.bucket] ? cap : '',
        system: 'Finance', count: decisions(it), fig: it.fig, title: it.title, detail: it.detail,
        href: it.panel ? `/finance/#/dashboard?open=${it.panel}` : `/finance/${it.href || '#/dashboard'}`,
        when: it.when || '', whenNote: it.whenNote || '', tone: it.tone || '', ...(it.said != null ? { said: it.said } : {}),
      });
    });
  });

  // ----- Documents: files received through the person's upload links and not reviewed, checked out, shared this week -----
  await part('Documents', async () => {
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
        wait.push({ id: 'checked-out', group: 'waiting', system: 'Documents', count: out.length, title: out.length === 1 ? 'File checked out to you' : 'Files checked out to you', detail: out.length === 1 ? `${sorted[0].title}; check it in when you are done, so others can change it` : 'check them in when you are done, so others can change them', href: out.length === 1 ? `/documents/#/doc/${sorted[0].id}` : '/documents/#/recent', when: dueWords(left), whenNote: 'the check-out ends', tone: left <= SOON_DAYS ? 'soon' : '' });
      }
      // Documents named people shared with the person this week: new to them.
      const shared = d.documents.filter((x) => !x.trashedAt && x.ownerId !== user.id && x.checkout?.userId !== user.id && (x.acl || []).some((g) => g.type === 'user' && g.id === user.id && g.at && days(g.at, today) < 7 && (!g.until || ymd(g.until) >= today)));
      if (shared.length) wait.push({ id: 'shared', group: 'new', system: 'Documents', count: shared.length, title: shared.length === 1 ? 'Document shared with you this week' : 'Documents shared with you this week', detail: listWords(shared.map((x) => x.title), 2), href: '/documents/#/shared', when: '', whenNote: '', tone: '' });
    }
  });

  // ----- Learn: the teacher's grading, the student's activities, the parent's children -----
  await part('Learn', async () => {
    if (user.role === 'teacher') {
      // Learn's own list for the teacher (public/js/portal/views/home.js teacherHome), from the same data
      // (GET /api/home), with the same rules and words: submissions to grade by class (late after two weeks), today's
      // rolls not taken (late once the class has ended, soon from an hour before it starts and while it runs), this
      // week's rolls not taken, scores to enter for work done in class, drafts to publish, and grade sheets to submit
      // once the term has ended. Each line opens the same place in Learn (a roll opens its side sheet there).
      const h = await ask('/api/home');
      if (!h) return;
      const now = String(h.now || `${today}T00:00`);
      const hhmm = now.slice(11, 16);
      const cls = (id) => (h.classes || []).find((c) => c.id === id) || null;
      const label = (c) => (c ? `${c.course.code} ${c.name}` : 'Learn');
      const learnId = (id) => String(id).replace(/[^a-z0-9]/gi, '').slice(0, 10); // Learn's shortId
      const bySection = (list, key) => [...list.reduce((m, x) => m.set(key(x), [...(m.get(key(x)) || []), x]), new Map())];
      // Submissions to grade, one line per class (Learn's "Late: waiting more than two weeks" and "Waiting").
      // Longest waiting first, as Learn lists them.
      const grading = bySection((h.toGrade || []).filter((a) => a.waiting > 0), (a) => a.sectionId || a.class?.id)
        .map(([id, list]) => [id, list, list.map((a) => a.since).filter(Boolean).sort()[0] || '9'])
        .sort((a, b) => a[2].localeCompare(b[2]));
      for (const [id, list] of grading) {
        const c = cls(id) || list[0].class || null;
        const n = list.reduce((a, x) => a + x.waiting, 0);
        const sorted = list.slice().sort((a, b) => String(a.since || '9').localeCompare(String(b.since || '9')));
        const oldest = sorted.find((a) => a.since) || null;
        const age = oldest ? days(oldest.since, today) : null;
        const late = age != null && age >= LEARN_LATE_DAYS;
        const learn = `/lms/#/home?open=grade-${learnId(id)}`;
        wait.push({
          id: `grade-${id}`, group: late ? 'late' : 'waiting', caption: late ? 'Late: waiting more than two weeks' : '', system: label(c), count: n, title: n === 1 ? 'Submission to grade' : 'Submissions to grade',
          detail: list.length === 1 ? sorted[0].title : `in ${plural(list.length, 'activity', 'activities')}${oldest ? `, ${oldest.title} waiting longest` : ''}`,
          href: learn, when: age == null ? '' : ageWords(age), whenNote: age == null ? '' : since(oldest.since), tone: late ? 'late' : '', said: late ? '' : null, // the caption says it
          panel: {
            why: age == null ? `${plural(n, 'submission')} ${n === 1 ? 'waits' : 'wait'} for your grade.` : age <= 0 ? `${oldest.title} was handed in today.` : `${oldest.title} has waited ${ageWords(age)}, since ${dayMonth(oldest.since)}.${late ? ' Learn counts work waiting more than two weeks as late.' : ''}`,
            whyLate: late,
            context: [c && `${label(c)} · ${c.course.title}`, 'Students see their score once you grade it.'].filter(Boolean).join('. '),
            bars: { title: 'By activity, longest waiting first', items: sorted.slice(0, 6).map((a) => ({ label: a.title, detail: a.since ? since(a.since) : '', value: a.waiting })) },
            // Learn's own button: the work waiting longest, to grade (a quiz's results, an assignment's hand-ins).
            action: { label: 'Start grading', href: `/lms/#/${sorted[0].kind === 'quiz' ? `quizzes/${sorted[0].id}/results` : `assignments/${sorted[0].id}`}` },
          },
        });
      }
      // Today's rolls not taken (Learn's "Today"/"Now"): late once the class has ended.
      const minutes = (a, b) => (Number(b.slice(0, 2)) * 60 + Number(b.slice(3, 5))) - (Number(a.slice(0, 2)) * 60 + Number(a.slice(3, 5)));
      for (const r of (h.rolls || []).filter((x) => !x.taken && x.students)) {
        const c = cls(r.sectionId);
        if (!c) continue;
        const before = minutes(hhmm, r.start);
        const during = r.start <= hhmm && r.end > hhmm;
        const when = during ? 'now' : before > 0 ? (before <= 90 ? `in ${plural(before, 'minute')}` : `at ${timeWords(r.start)}`) : `ended at ${timeWords(r.end)}`;
        const tone = during || (before > 0 && before <= 60) ? 'soon' : before <= 0 ? 'late' : '';
        wait.push({
          id: `roll-${r.sectionId}`, group: tone === 'late' ? 'late' : 'due', system: label(c), count: 1, fig: num(r.students), title: 'Students to mark on the roll',
          detail: `${c.course.title}, ${timeRange(r.start, r.end)}${c.room ? ` in ${c.room}` : ''}${r.lastDate ? ` · last taken ${dayMonth(r.lastDate)}` : ' · not taken yet this term'}`,
          href: `/lms/#/home?open=roll-${learnId(r.sectionId)}`, when, whenNote: '', tone,
        });
      }
      // This week's rolls not taken, scores to enter for work done in class, drafts (Learn's "Waiting").
      for (const [id, list] of bySection(h.missedRolls || [], (m) => m.sectionId)) {
        const sorted = list.slice().sort((a, b) => a.date.localeCompare(b.date));
        wait.push({
          id: `missed-${id}`, group: 'waiting', system: label(cls(id)), count: list.length, title: list.length === 1 ? 'Roll not taken' : 'Rolls not taken',
          detail: listWords(sorted.map((m) => weekdayMonth(m.date))), href: `/lms/#/classes/${id}/attendance`,
          when: ageWords(days(sorted[0].date, today)), whenNote: since(sorted[0].date), tone: '',
        });
      }
      for (const a of (h.activities || []).filter((x) => x.inClass && x.dueAt && x.dueAt <= now && x.scored < x.students)) {
        wait.push({
          id: `scores-${a.id}`, group: 'waiting', system: label(cls(a.sectionId)), count: 1, fig: num(a.students - a.scored), title: 'Scores to enter for work done in class',
          detail: `${a.title} · ${num(a.scored)} of ${plural(a.students, 'student')} ${a.scored === 1 ? 'has' : 'have'} a score`, href: `/lms/#/${a.kind === 'quiz' ? 'quizzes' : 'assignments'}/${a.id}`,
          when: ageWords(days(a.dueAt, today)), whenNote: `done ${dayMonth(a.dueAt)}`, tone: '',
        });
      }
      for (const [id, list] of bySection(h.drafts || [], (x) => x.sectionId)) {
        const sorted = list.slice().sort((a, b) => String(a.dueAt || '9').localeCompare(String(b.dueAt || '9')));
        const first = sorted[0];
        const left = first.dueAt ? days(today, first.dueAt) : null;
        const tone = dueTone(left);
        wait.push({
          id: `drafts-${id}`, group: tone === 'late' ? 'late' : 'waiting', system: label(cls(id)), count: list.length, title: list.length === 1 ? 'Draft to publish' : 'Drafts to publish',
          detail: `${list.length === 1 ? `${first.title}, ${plural(first.points, 'point')}` : listWords(sorted.map((x) => x.title))} · students cannot see ${list.length === 1 ? 'it' : 'them'} yet`,
          href: list.length === 1 ? (first.kind === 'quiz' ? `/lms/#/quizzes/${first.id}/edit` : `/lms/#/assignments/${first.id}`) : `/lms/#/classes/${id}/activities`,
          when: left == null ? '' : left < 0 ? ageWords(-left) : left === 0 ? 'due today' : dueWords(left), whenNote: left != null && left !== 0 ? `due ${dayMonth(first.dueAt)}` : '', tone,
        });
      }
      // Grade sheets still to submit once the term has ended (before then, Learn shows them as not due yet).
      const open = (h.gradeSheets || []).filter((g) => ['none', 'draft', 'returned'].includes(g.status));
      if (open.length && h.term?.endDate && today > h.term.endDate) {
        wait.push({
          id: 'grade-sheets', group: 'waiting', system: 'Academic', count: open.length, title: open.length === 1 ? 'Grade sheet to submit' : 'Grade sheets to submit',
          detail: listWords(open.map((g) => label(cls(g.sectionId)))), href: '/academic/#/grade-sheets', when: ageWords(days(h.term.endDate, today)), whenNote: `term ended ${dayMonth(h.term.endDate)}`, tone: '',
        });
      }
    }
  });
  await part('Learn', async () => {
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
        // The one due-date rule (Learn's To do): due today or past is late, within SOON_DAYS soon. Under "Late" the
        // figure is how long past the date ("3 days", "due 14 December"), never "3 days late".
        const toneOf = (a) => (a.overdue ? 'late' : dueTone(a.dueAt ? days(today, a.dueAt) : null));
        const late = sorted.filter((a) => toneOf(a) === 'late');
        // Learn's notes: "closes Tuesday", "due Tuesday 22 December"; past the date, in full: "was due 16 December".
        const dueOn = (a) => (toneOf(a) === 'late' && days(today, a.dueAt) < 0 ? `was due ${dayMonth(a.dueAt)}` : `${a.kind === 'quiz' ? 'closes' : 'due'} ${dueDay(a.dueAt)}`);
        const whenOf = (a, d) => (d == null ? '' : d < 0 ? ageWords(-d) : d === 0 ? 'due today' : dueWords(d));
        wait.push({
          id: `class-${first.sectionId}`, group: late.length ? 'late' : 'due', system: c ? `${c.code}` : 'Learn', count: list.length,
          title: `${list.length === 1 ? 'Activity' : 'Activities'} to do in ${c?.title || 'your class'}`,
          detail: listWords(sorted.map((a) => a.title), 2),
          href: `/lms/#/classes/${first.sectionId}`, when: whenOf(first, left), whenNote: left == null || left === 0 ? '' : dueOn(first), tone: toneOf(first) || (late.length ? 'late' : ''),
          panel: {
            why: late.length ? `${late.length === 1 ? 'One is' : `${num(late.length)} are`} due today or past the due date.` : left == null ? `${plural(list.length, 'activity', 'activities')} to do.` : `The first ${first.kind === 'quiz' ? 'closes' : 'is due'} ${dueWords(left)}.`,
            whyLate: Boolean(late.length),
            context: [c && `${c.code} · ${c.title}`, first.class?.teacher?.name].filter(Boolean).join(' · '),
            rows: { title: 'In order', items: sorted.map((a) => ({ title: a.title, detail: [a.kind === 'quiz' ? 'Quiz' : 'Task', a.points ? `${num(a.points)} points` : ''].filter(Boolean).join(' · '), n: a.dueAt ? (days(today, a.dueAt) === 0 ? 'due today' : dueWords(days(today, a.dueAt))) : 'no due date', nNote: a.dueAt ? `${dayMonth(a.dueAt)}, ${timeWords(a.dueAt.slice(11, 16))}` : '', tone: toneOf(a), href: `/lms/#/${a.kind === 'quiz' ? 'quizzes' : 'assignments'}/${a.id}` })) },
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
        const long = age >= LEARN_LATE_DAYS;
        passed.push({ id: 'my-enrollment', group: 'passed', system: 'Learn', count: pending.length, title: pending.length === 1 ? `Your request for ${sorted[0].section?.course?.code || 'a class'}` : 'Your enrollment requests', detail: `${pending.length === 1 ? 'with the registrar' : `${listWords(sorted.map((e) => e.section?.course?.code))}, with the registrar`}${long ? ', more than two weeks' : '; you get a notification once it is decided'}`, href: '/lms/#/enroll/mine', when: ageWords(age), whenNote: since(sorted[0].createdAt), tone: long ? 'late' : '', said: long ? 'Waiting more than two weeks' : null });
      }
    }
  });
  await part('Learn', async () => {
    if (user.role === 'guardian') {
      // The parent's Learn home (GET /api/guardian/home, public/js/portal/views/guardian.js), read the same way and
      // under its captions ("Behind in class", "Due in the next week"): each part only as far as that child's link
      // shares it. Nothing here is the parent's own work, so the sheet is "Worth a look" (as on Learn), each line one
      // thing to look at (its figure says how many activities or absences); requests to enroll are with the school,
      // under the rule.
      const g = await ask('/api/guardian/home');
      const BEHIND = 'Behind in class';
      for (const c of g?.children || []) {
        const sid = c.student.id;
        const who = c.student.name.split(' ')[0];
        const label = (s) => `${s.course.code} ${s.name}`;
        const acts = (c.activities || []).flatMap((k) => k.items.map((a) => ({ ...a, cls: k.class })));
        children.push({
          id: sid, name: c.student.name, program: [c.student.program?.code, c.student.yearLevel].filter(Boolean).join(' '), relationship: c.relationship || '',
          average: c.grades?.average ?? null, attendance: c.attendance?.rate ?? null, classes: c.enrollment?.classes ?? null, due: c.activities ? acts.filter((a) => a.state === 'due').length : null,
        });
        // Requests to enroll: with the school (the registrar), under the rule; red after two weeks (Learn's "Waiting on
        // the school more than two weeks"), still not the parent's to do.
        each('Learn', c.enrollment?.requests, (r) => {
          const age = days(r.createdAt, today);
          const late = age >= LEARN_LATE_DAYS;
          passed.push({
            id: `child-req-${r.id}`, group: 'passed', system: who, count: 1, fig: '1', title: `Request to enroll in ${label(r.section)}`,
            detail: `${r.section.course.title} · ${r.status === 'waitlisted' ? `number ${r.position} on the waitlist` : 'still with the registrar'}${late ? ', more than two weeks' : ''}`,
            href: `/lms/#/children/${sid}/enrollment`, when: ageWords(age), whenNote: since(r.createdAt), tone: late ? 'late' : '', said: late ? 'Waiting on the school more than two weeks' : null,
          });
        });
        for (const k of c.activities || []) {
          // Past the due date and not handed in (late), and due in the next week.
          const late = k.items.filter((a) => a.state === 'missing' || a.state === 'overdue');
          if (late.length) {
            const worst = late[0];
            wait.push({
              id: `child-late-${sid}-${k.class.id}`, group: 'late', caption: BEHIND, system: who, count: 1, fig: num(late.length), title: late.length === 1 ? 'Activity past the due date' : 'Activities past the due date',
              detail: `${label(k.class)} · ${listWords(late.map((a) => a.title), 2)} · ${late.some((a) => a.state === 'overdue') ? 'late work is still accepted' : 'not handed in'}`,
              href: `/lms/#/children/${sid}/activities`, when: ageWords(days(worst.dueAt, today)), whenNote: `${worst.kind === 'quiz' ? 'closed' : 'due'} ${dayMonth(worst.dueAt)}`, tone: 'late',
            });
          }
          const due = k.items.filter((a) => a.state === 'due' && a.dueAt && days(today, a.dueAt) <= 7);
          if (due.length) {
            const left = days(today, due[0].dueAt);
            wait.push({
              id: `child-due-${sid}-${k.class.id}`, group: 'due', caption: 'Due in the next week', system: who, count: 1, fig: num(due.length), title: due.length === 1 ? 'Activity to hand in' : 'Activities to hand in',
              detail: `${label(k.class)} · ${listWords(due.map((a) => a.title), 2)}`,
              href: `/lms/#/children/${sid}/activities`, when: left <= 0 ? 'due today' : dueWords(left), whenNote: left <= 0 ? '' : `${due[0].kind === 'quiz' ? 'closes' : 'due'} ${dueDay(due[0].dueAt)}`, tone: dueTone(left),
            });
          }
        }
        // Below the passing grade in a class (Learn's "Behind in class"; no rule makes it late).
        for (const r of c.grades?.classes || []) {
          if (r.percent != null && r.percent < g.passingGrade) {
            wait.push({ id: `child-low-${sid}-${r.class.id}`, group: 'late', caption: BEHIND, system: who, count: 1, fig: `${r.percent}%`, title: `Below the passing ${g.passingGrade}%`, detail: `${label(r.class)} · running grade on ${r.scored} of ${r.total} activities`, href: `/lms/#/children/${sid}/grades`, when: '', whenNote: '', tone: '' });
          }
        }
        // Absences: late from the school's alert (Learn's rule); fewer are only good to know, on Learn.
        if (c.attendance && c.attendance.absent >= (g.absenceAlert || 3)) {
          const marks = c.attendance.classes.flatMap((k) => k.days.filter((x) => x.status === 'absent'));
          const last = marks.map((x) => x.date).sort().at(-1);
          const ago = last ? days(last, today) : null;
          wait.push({
            id: `child-absent-${sid}`, group: 'late', caption: BEHIND, system: who, count: 1, fig: num(c.attendance.absent), said: `${g.absenceAlert || 3} absences or more`, title: c.attendance.absent === 1 ? 'Absence from class' : 'Absences from class',
            detail: `this term; the school alerts parents from ${plural(g.absenceAlert || 3, 'absence')}`, href: `/lms/#/children/${sid}/attendance`,
            when: ago == null ? '' : ageWords(ago), whenNote: last ? `absent on ${dayMonth(last)}` : '', tone: 'late',
          });
        }
      }
      // For the empty sheet: the children's next activity due, past the week the sheet shows.
      const next = (g?.children || []).flatMap((c) => (c.activities || []).flatMap((k) => k.items.filter((a) => a.state === 'due' && a.dueAt && days(today, a.dueAt) >= 0).map((a) => ({ title: a.title, who: c.student.name.split(' ')[0], dueAt: a.dueAt, kind: a.kind }))))
        .sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0];
      if (next) nextDue = { title: next.title, child: next.who, date: ymd(next.dueAt), when: days(today, next.dueAt) === 0 ? 'today' : dueWords(days(today, next.dueAt)), verb: next.kind === 'quiz' ? 'closes' : 'is due' };
    }
  });

  // ----- System (the administrator's account): the Security monitor's checks that need a look, and locked sign-ins -----
  await part('System', async () => {
    if (!system) return;
    const m = await ask('/api/system/monitor');
    const href = (h) => (!h ? '/admin#/system/monitor' : h.startsWith('#') ? `/admin${h}` : h);
    each('System', (m?.status?.checks || []).filter((c) => c.state === 'bad' || c.state === 'warn'), (c) => wait.push({
      id: `check-${c.id}`, group: c.state === 'bad' ? 'late' : 'waiting', caption: c.state === 'bad' ? 'Checks that failed' : '', system: 'System', count: 1, fig: '1',
      title: c.label, detail: c.detail, href: href(c.href), when: '', whenNote: '', tone: c.state === 'bad' ? 'late' : '', said: c.state === 'bad' ? 'Failed' : null,
    }));
    const locks = (await ask('/api/system/locks')) || [];
    if (locks.length) {
      wait.push({ id: 'locks', group: 'waiting', system: 'System', count: locks.length, title: locks.length === 1 ? 'Sign-in locked after wrong passwords' : 'Sign-ins locked after wrong passwords', detail: `${listWords(locks.map((l) => l.username || l.ip).filter(Boolean), 3)} · each opens again by itself; unlock one sooner only once you know who it is`, href: '/admin#/system/users', when: '', whenNote: '', tone: '' });
    }
  });

  const order = { late: 0, pay: 1, due: 2, waiting: 3, close: 4, new: 5 };
  wait.sort((a, b) => order[a.group] - order[b.group]);
  // unread: the modules that could not be read just now (the sheet names them instead of saying nothing waits).
  // title: the sheet's own title where it is not "Waiting for you" (a parent's, as on Learn: "Worth a look").
  // scope 'system': the administrator's home, System work only (the sheet says each office's work is on its dashboard).
  const more = { unread, ...(system ? { scope: 'system' } : {}) };
  return user.role === 'guardian' ? { wait, passed, children, next: nextDue, title: 'Worth a look', ...more } : { wait, passed, ...more };
}

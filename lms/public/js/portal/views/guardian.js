// Parents & guardians: the students linked to them, and for each student only what the
// registrar shared (enrollment, schedule, grades, attendance, activities). Read-only.
// Also the students' side: who is linked to them and what each can see.
import { api } from '../../api.js';
import { html, mount, empty, fmtDate, fmtDateTime, timeAgo, dueText, initials, badge, statusBadge, option } from '../../ui.js';
import { pageHead } from '../../shell.js';
import { icon } from '../../icons.js';
import { GUARDIAN_VIEWS } from '/shared/guardians.js';
import { classLabel, gradeText, has } from '../common.js';
import { timetable } from './schedule.js';
import { dash, head, grid, rail, sheet, group, line, empty as nothingWaits, note, block, say, rows, dates, bars, btn, kv, panel, layerHref, wireLayers, ageWords, dueWords, dueTone, plural, daysBetween, loadingSheet, failedSheet } from '../../dash.js';
import { shortId, pct as percent, times, listWords, groupBy, localDay, addDaysTo, noClassRuns, noClassRow, dayWord, dayMonth, longDate, shortDay, time, timeRange, meets, monthTotal, learnHead } from './home.js';
import { clearWords, attendanceWhy } from './home-words.js';

const VIEW = Object.fromEntries(GUARDIAN_VIEWS.map((v) => [v.id, v]));
const TAB_ICON = { overview: 'home', enrollment: 'clipboard', schedule: 'calendar', grades: 'chart', attendance: 'check', activities: 'task' };
const ALERT = { info: ['info', 'info'], warn: ['warn', 'flag'], bad: ['danger', 'flag'] };
const pct = (n) => (n == null ? '—' : `${n}%`);

const studentLine = (s) => [s.program ? `${s.program.code} · Year ${s.yearLevel}` : `Year ${s.yearLevel}`, s.studentNo, s.campusName].filter(Boolean).join(' · ');
const viewChips = (views) => (views.length
  ? html`<div class="chips small-chips">${views.map((id) => html`<span class="chip static">${VIEW[id].label}</span>`)}</div>`
  : html`<p class="hint">Nothing shared yet. The registrar's office chooses what you can see.</p>`);
const alertList = (alerts) => (alerts.length
  ? html`<div class="list">${alerts.map((a) => html`<div class="list-item"><span class="item-ic ${ALERT[a.kind][0]}">${icon(ALERT[a.kind][1], 16)}</span><span class="grow">${a.text}</span></div>`)}</div>`
  : '');

// Figures for one student, from whatever the link shares.
function figures(c) {
  const out = [];
  if (c.average !== undefined) out.push(['Running grade', pct(c.average), 'across classes this term']);
  if (c.attendance) out.push(['Attendance', pct(c.attendance.rate), `${c.attendance.absent} absent · ${c.attendance.late} late`]);
  if (c.enrollment) out.push(['Enrolled', `${c.enrollment.units} units`, `${c.enrollment.classes} class${c.enrollment.classes === 1 ? '' : 'es'}${c.enrollment.pending ? ` · ${c.enrollment.pending} pending` : ''}`]);
  if (c.activities) out.push(['Activities', `${c.activities.due} due`, c.activities.missing + c.activities.overdue ? `${c.activities.missing + c.activities.overdue} late, not handed in` : 'nothing late']);
  return out.length ? html`<div class="stats small">${out.map(([l, v, s]) => html`<div><small>${l}</small><strong>${v}</strong><span class="muted small">${s}</span></div>`)}</div>` : '';
}

// Your students (the guardian's home): the day sheet. One "Worth a look" sheet across every linked student, each line
// led by the student's name; each student's figures on the desk; grades by class below. Only what each link shares.
export async function guardianHomeView(el, params, query) {
  // While the page reads (after a moment, so a quick read does not flicker), and when it cannot be read: the head
  // stays and the sheet says so. The head is the same line in every state, built before the read (learnHead).
  const top = learnHead('Parent or guardian');
  const slow = setTimeout(() => !el.childElementCount && mount(el, loadingSheet(top.title, { context: top.context, sheetTitle: 'Worth a look' })), 150);
  let d;
  try {
    d = await api.get('/api/guardian/home');
  } catch (err) {
    if (err?.status === 401) throw err; // signed out: the app frame asks to sign in again
    // Plain words only: a server's own message is not for a parent.
    mount(el, failedSheet(top.title, err?.status ? '' : 'ATLAS could not reach the server', { context: top.context, sheetTitle: 'Worth a look' }));
    return () => {};
  } finally {
    clearTimeout(slow);
  }
  const T = d.today;
  const kids = d.children;
  const firstOf = (c) => c.student.name.split(' ')[0];
  const head0 = head(top);
  if (!kids.length) {
    mount(el, dash(head0, grid(sheet({ title: 'Worth a look', id: 'look-h' },
      nothingWaits('No students are linked to your account yet.', ' The registrar\u2019s office links your account to your student and chooses what you can follow. Contact them if you expected to see someone here.')))));
    return () => {};
  }

  // A class's side sheet, per kind of line that opens it, so the sheet repeats that line's figure: 'cls' (the running
  // grade), 'late' (work past the due date), 'due' (work due this week), 'abs' (absences or times late).
  const wanted = new Map(); // id → { c, sectionId, kind, fig, title }
  const clsId = (c, sectionId, kind = 'cls', fig = '', title = '') => {
    const id = `${kind}-${shortId(c.student.id)}-${shortId(sectionId)}`;
    if (!wanted.has(id)) wanted.set(id, { c, sectionId, kind, fig, title });
    return id;
  };
  const reqId = (r) => `req-${shortId(r.id)}`;
  const label = (s) => `${s.course.code} ${s.name}`;
  const hasPanel = (c) => ['grades', 'activities', 'attendance'].some((v) => c.views.includes(v));
  const activitiesIn = (c, sectionId) => c.activities?.find((x) => x.class.id === sectionId)?.items || [];

  // ----- Worth a look -----
  const longWait = [];
  const behind = [];
  const withSchool = [];
  const dueSoon = [];
  const goodToKnow = [];
  for (const c of kids) {
    const who = firstOf(c);
    for (const r of c.enrollment?.requests || []) {
      const age = daysBetween(localDay(r.createdAt), T);
      const s = r.section;
      (age >= 14 ? longWait : withSchool).push(line({
        fig: 1, title: `Request to enroll in ${label(s)}`, where: who, opens: reqId(r),
        detail: `${s.course.title} · ${r.status === 'waitlisted' ? `number ${r.position} on the waitlist` : 'still with the registrar'}.${d.term?.enrollEnd && d.term.enrollEnd >= T ? ` Enrollment closes on ${dayMonth(d.term.enrollEnd)}.` : ''}`,
        when: ageWords(age), whenNote: `since ${dayMonth(localDay(r.createdAt))}`, tone: age >= 14 ? 'late' : '', said: age >= 14 ? '' : null,
      }));
    }
    for (const k of c.activities || []) {
      const late = k.items.filter((a) => a.state === 'missing' || a.state === 'overdue');
      if (late.length) {
        const worst = late[0];
        behind.push(line({
          fig: late.length, title: late.length === 1 ? 'Activity past the due date' : 'Activities past the due date', where: who, opens: clsId(c, k.class.id, 'late', String(late.length), `${late.length === 1 ? 'Activity' : 'Activities'} past the due date`),
          detail: `${label(k.class)} · ${listWords(late.map((a) => a.title))} · ${late.some((a) => a.state === 'overdue') ? 'late work is still accepted' : 'not handed in'}`,
          when: ageWords(daysBetween(worst.dueAt.slice(0, 10), T)), whenNote: `${worst.kind === 'quiz' ? 'closed' : 'due'} ${dayMonth(worst.dueAt)}`, tone: 'late',
        }));
      }
      const due = k.items.filter((a) => a.state === 'due' && a.dueAt && daysBetween(T, a.dueAt.slice(0, 10)) <= 7);
      if (due.length) {
        const byDay = groupBy(due, (a) => a.dueAt.slice(0, 10));
        const verb = (list) => (list.every((a) => a.kind === 'quiz') ? (list.length > 1 ? 'close' : 'closes') : list.length > 1 ? 'are due' : 'is due');
        const days = Object.entries(byDay).map(([day, list], i) => `${listWords(list.map((a) => a.title.split(':')[0]))}${i ? '' : ` ${verb(list)}`} ${dayWord(T, day)}`);
        dueSoon.push(line({
          fig: due.length, title: due.length === 1 ? 'Activity to hand in' : 'Activities to hand in', where: who, opens: hasPanel(c) ? clsId(c, k.class.id, 'due', String(due.length), `${due.length === 1 ? 'Activity' : 'Activities'} to hand in`) : '', href: `#/children/${c.student.id}/activities`,
          detail: `${label(k.class)} · ${due.length === 1 ? due[0].title : days.join('; ')}`,
          // One rule for due dates on every dashboard (dueTone): within a week is amber, as on the student's own page.
          // The age first, then its note ("in 7 days", "due Thursday 24 December"), as on the ATLAS home.
          when: dueWords(daysBetween(T, due[0].dueAt.slice(0, 10))), whenNote: `${due[0].kind === 'quiz' ? 'closes' : 'due'} ${dayWord(T, due[0].dueAt).replace(/^on /, '')}`,
          tone: dueTone(daysBetween(T, due[0].dueAt.slice(0, 10))),
        }));
      }
    }
    for (const g of c.grades?.classes || []) {
      if (g.percent != null && g.percent < d.passingGrade) behind.push(line({ fig: percent(g.percent), title: `Below the passing ${d.passingGrade}%`, where: who, opens: clsId(c, g.class.id), detail: `${label(g.class)} · running grade on ${g.scored} of ${g.total} activities` }));
    }
    if (c.attendance) {
      const marks = c.attendance.classes.flatMap((k) => k.days.map((x) => ({ ...x, sectionId: k.class.id, cls: k.class })));
      const lates = marks.filter((x) => x.status === 'late');
      const absents = marks.filter((x) => x.status === 'absent');
      const sections = [...new Set(marks.map((x) => x.sectionId))];
      const target = (n, title) => (sections.length === 1 ? { opens: clsId(c, sections[0], 'abs', String(n), title) } : { href: `#/children/${c.student.id}/attendance` });
      const when = (list) => list.map((x) => x.date).sort().at(-1);
      if (absents.length) {
        (absents.length >= d.absenceAlert ? behind : goodToKnow).push(line({
          fig: absents.length, title: absents.length === 1 ? 'Absence from class' : 'Absences from class', where: who, ...target(absents.length, absents.length === 1 ? 'Absence from class' : 'Absences from class'),
          detail: `${sections.length === 1 ? `${label(absents[0].cls)} · ` : ''}${listWords(absents.map((x) => longDate(x.date)).reverse())}${lates.length ? `. Late ${times(lates.length)}.` : '.'}`,
          when: ageWords(daysBetween(when(absents), T)), whenNote: `absent on ${dayMonth(when(absents))}`, tone: absents.length >= d.absenceAlert ? 'late' : '', said: absents.length >= d.absenceAlert ? `${d.absenceAlert} absences or more` : null,
        }));
      } else if (lates.length) {
        goodToKnow.push(line({
          fig: lates.length, title: 'Times late to class', where: who, ...target(lates.length, 'Times late to class'),
          detail: `${sections.length === 1 ? `${label(lates[0].cls)} · ` : ''}${listWords(lates.map((x) => longDate(x.date)).reverse())}. No absences.`,
          when: ageWords(daysBetween(when(lates), T)), whenNote: `late on ${dayMonth(when(lates))}`,
        }));
      }
    }
  }
  const count = longWait.length + behind.length + withSchool.length + dueSoon.length + goodToKnow.length;
  const names = listWords(kids.map(firstOf));
  // What is clear, said once, only about what is shared (clearWords). Hand-ins and absences only: "late to class" is not late work, so the sentence never denies a line above it.
  const clearLine = clearWords(kids.map((c) => ({
    who: firstOf(c),
    late: c.activities ? c.activities.reduce((n, k) => n + k.items.filter((a) => a.state === 'missing' || a.state === 'overdue').length, 0) : null,
    absent: c.attendance ? c.attendance.absent : null,
  })));
  const nextDate = (d.events || [])[0];
  const look = sheet({ title: 'Worth a look', id: 'look-h', sum: count ? `${plural(count, 'thing')} about ${names}` : '' },
    group('Waiting on the school more than two weeks', longWait, { late: true }),
    group('Behind in class', behind, { late: true }),
    group('Waiting on the school', withSchool),
    group('Due in the next week', dueSoon),
    group('Good to know', goodToKnow),
    !count ? nothingWaits('Nothing needs a look.', nextDate ? ` The next date at school: ${nextDate.title}, ${dayWord(T, nextDate.startDate)}.` : ` Nothing is due in the next week for ${names}.`) : '',
    clearLine ? note(clearLine, { late: false }) : '');

  // ----- One block per student: the same figures in the same order -----
  const studentBlocks = kids.map((c, i) => {
    const who = firstOf(c);
    const figs = [];
    if (c.grades) {
      const g = c.grades;
      const scored = g.classes.reduce((n, x) => n + x.scored, 0);
      const total = g.classes.reduce((n, x) => n + x.total, 0);
      const diff = g.average != null && g.lastTerm ? Math.round((g.average - g.lastTerm.average) * 10) / 10 : null;
      figs.push(html`<div><span class="t-val">${g.average == null ? '—' : percent(g.average)}</span><p class="t-say">${g.average == null ? 'running grade: nothing scored yet' : diff != null ? `running grade, ${diff === 0 ? 'the same as' : `${diff > 0 ? 'up' : 'down'} ${plural(Math.abs(diff), 'point')} from`} last term` : `running grade, on ${scored} of ${plural(total, 'activity', 'activities')}`}</p></div>`);
    }
    if (c.attendance) {
      const a = c.attendance;
      figs.push(html`<div><span class="t-val">${a.rate == null ? '—' : `${a.rate}%`}</span><p class="t-say">${!a.meetings ? 'attendance: none taken yet' : `attendance: ${a.absent ? `present at ${a.present + a.late} of ${a.meetings} meetings, absent ${times(a.absent)}` : `all ${a.meetings} meetings`}, ${a.late ? `late ${times(a.late)}` : 'never late'}`}</p></div>`);
    }
    const s = c.student;
    const bits = [s.program ? `${s.program.code}, year ${s.yearLevel}` : `Year ${s.yearLevel}`];
    if (c.enrollment) bits.push(`${plural(c.enrollment.units, 'unit')} in ${plural(c.enrollment.classes, 'class', 'classes')}`);
    if (c.schedule) {
      const m = nextMeeting(c.schedule, d);
      if (m) bits.push(`next class ${dayWord(T, m.date).replace(/^on /, '')} at ${time(m.start)}, ${label(m.section)}${m.section.room ? ` in ${m.section.room}` : ''}`);
    }
    const notShared = GUARDIAN_VIEWS.filter((v) => !c.views.includes(v.id)).map((v) => v.label.toLowerCase());
    const sentence = `${bits.join(' · ')}${notShared.length ? ` · ${listWords(notShared).replace(/^./, (x) => x.toUpperCase())} ${notShared.length > 1 ? 'are' : 'is'} not shared with you for ${who}` : ''}.`;
    return block({ title: s.name, total: c.relationship, id: `kid-${i}-h`, link: { href: `#/children/${s.id}`, label: `${who}\u2019s page` } },
      figs.length ? html`<div class="t-stats">${figs}</div>` : '', say(sentence));
  });

  // ----- Running grade by class -----
  const withGrades = kids.filter((c) => c.grades || c.enrollment?.requests?.length);
  const gradeBlock = withGrades.some((c) => c.grades) ? block({ title: 'Running grade by class', total: `passing is ${d.passingGrade}%`, id: 'grade-h', span: 't-s8 lp-grades' },
    // One bar list with a caption per student, so the bars of every student line up.
    bars(withGrades.flatMap((c) => {
      const items = [
        ...(c.grades?.classes || []).map((g) => {
          const checking = activitiesIn(c, g.class.id).filter((a) => a.state === 'to-grade').length;
          return { label: html`<a class="t-link" href="${layerHref(clsId(c, g.class.id))}" data-opens="${clsId(c, g.class.id)}" aria-haspopup="dialog">${label(g.class)} · ${g.class.course.title}</a>`, detail: `· ${[g.class.teacher?.name, `${g.scored} of ${g.total} scored${checking ? `, ${checking} being checked` : ''}`].filter(Boolean).join(' · ')}`, value: g.percent ?? 0, shown: g.percent != null ? percent(g.percent) : 'no score yet', none: g.percent == null };
        }),
        ...(c.enrollment?.requests || []).map((r) => ({ label: html`<a class="t-link" href="${layerHref(reqId(r))}" data-opens="${reqId(r)}" aria-haspopup="dialog">${label(r.section)} · ${r.section.course.title}</a>`, detail: `· ${[r.section.teacher?.name, 'not enrolled yet'].filter(Boolean).join(' · ')}`, value: 0, shown: 'no grade', none: true })),
      ];
      return items.length ? [{ caption: firstOf(c) }, ...items] : [];
    }), { max: 100 }),
    say(`You can follow these records, not change them. ${names} can see that you follow their records.`)) : '';

  // ----- Coming up at school -----
  const comingRows = [];
  for (const r of noClassRuns(d.events || [], T)) comingRows.push(noClassRow(r));
  for (const e of (d.events || []).filter((x) => !x.noClasses)) comingRows.push({ date: e.startDate < T ? T : e.startDate, title: e.title, detail: [e.endDate && e.endDate !== e.startDate ? `to ${longDate(e.endDate)}` : '', e.startTime ? timeRange(e.startTime, e.endTime || e.startTime) : '', e.location].filter(Boolean).join(' · ') });
  const coming = comingRows.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4).map((x) => ({ ...x, sub: shortDay(x.date) }));
  const comingBlock = coming.length ? block({ title: 'Coming up at school', total: monthTotal(coming), id: 'up-h', span: 't-s4 lp-coming', link: has('calendar') ? { href: '#/calendar', label: 'School calendar' } : has('news') ? { href: '#/news', label: 'News & events' } : null }, dates(coming)) : '';

  // ----- Side sheets: each request, each class -----
  const reqPanels = kids.flatMap((c) => (c.enrollment?.requests || []).map((r) => {
    const who = firstOf(c);
    const s = r.section;
    const asked = localDay(r.createdAt);
    const age = daysBetween(asked, T);
    const closes = d.term?.enrollEnd;
    return panel({
      id: reqId(r), fig: '1', title: `${who}\u2019s request to enroll in ${label(s)}`,
      why: r.status === 'waitlisted' ? `On the waitlist, number ${r.position}, for ${ageWords(age)}, since ${dayMonth(asked)}.` : `${age ? `With the registrar for ${ageWords(age)}, since ${dayMonth(asked)}` : 'Asked today'}. The registrar has not decided it yet.`, whyLate: age >= 14,
      context: `${who} is not in this class until the registrar approves the request.`,
      body: html`${kv([
        ['Class', `${label(s)}, ${s.course.title} · ${plural(s.course.units, 'unit')}`],
        s.teacher ? ['Teacher', s.teacher.name] : null,
        meets(s) ? ['Meets', `${meets(s)}${s.room ? `, ${s.room}` : ''}`] : null,
        s.capacity ? ['Seats', `${s.taken} of ${s.capacity} taken, ${s.taken < s.capacity ? 'so there is room' : 'the class is full'}`] : null,
        closes ? ['Enrollment closes', `${longDate(closes)}${closes >= T ? `, ${dueWords(daysBetween(T, closes))}` : ''}`] : null,
      ])}
        <h3>What has happened</h3>
        ${rows([
          { title: `${who} asked to enroll`, detail: longDate(asked), n: 'done', cls: 'done' },
          { title: r.status === 'waitlisted' ? 'A seat opens for the waitlist' : 'The registrar reviews the request', detail: `Office of the Registrar · no answer for ${ageWords(age)}`, n: 'waiting', cls: 'next' },
          { title: `${who} joins the class`, detail: `It then shows in ${who}\u2019s schedule, grades and attendance`, n: 'after that', tone: 'none' },
        ])}
        <h3>What you can do</h3>
        <p class="t-say">Only ${who} or the registrar can change the request. You can ask the registrar\u2019s office about it, or remind ${who} to follow it up${closes && closes >= T ? ` before ${dayMonth(closes)}` : ''}.</p>`,
      foot: html`${btn(`${who}\u2019s enrollment`, { href: `#/children/${c.student.id}/enrollment` })}${btn('Close', { second: true, attrs: 'data-close' })}`,
    });
  }));
  const classPanels = kids.filter(hasPanel).flatMap((c) => {
    const who = firstOf(c);
    const sections = new Map();
    for (const g of c.grades?.classes || []) sections.set(g.class.id, g.class);
    for (const k of c.activities || []) sections.set(k.class.id, k.class);
    for (const k of c.attendance?.classes || []) sections.set(k.class.id, k.class);
    return [...sections.values()].flatMap((s) => {
      const g = c.grades?.classes.find((x) => x.class.id === s.id);
      const items = activitiesIn(c, s.id);
      const att = c.attendance?.classes.find((x) => x.class.id === s.id);
      const todo = items.filter((a) => ['due', 'overdue', 'missing'].includes(a.state));
      const scored = items.filter((a) => a.state === 'scored');
      const checking = items.filter((a) => a.state === 'to-grade' || a.state === 'handed-in');
      const later = items.filter((a) => a.state === 'not-open');
      const a = att?.summary;
      const work = html`
          ${c.activities ? html`<h3>To hand in</h3>${todo.length ? rows(todo.map((x) => ({ title: x.title, detail: `${[x.type, plural(x.points, 'point')].filter(Boolean).join(', ')} · ${x.kind === 'quiz' ? 'closes' : 'due'} ${longDate(x.dueAt)}`, n: x.state === 'due' ? dueWords(daysBetween(T, x.dueAt.slice(0, 10))) : x.state === 'overdue' ? 'late, still accepted' : 'missing', tone: x.state === 'due' ? dueTone(daysBetween(T, x.dueAt.slice(0, 10))) : 'late' }))) : say('Nothing to hand in now.')}` : ''}
          ${c.activities && scored.length ? html`<h3>Scored so far</h3>${bars(scored.map((x) => ({ label: x.title, value: x.points ? (x.score / x.points) * 100 : 0, shown: `${x.score} of ${x.points}` })), { max: 100 })}` : ''}
          ${c.activities && checking.length ? say(`Handed in and being checked: ${listWords(checking.map((x) => x.title))}.`) : ''}`;
      // (On the attendance sheet the reason above already gives the days late, so they are not said twice.)
      const attendance = (days = true) => html`
          ${a ? html`<h3>Attendance</h3>${say(!(a.present + a.late + a.absent + a.excused) ? 'No attendance taken yet in this class.' : `${a.absent ? `Present at ${a.present + a.late} of ${a.present + a.late + a.absent} meetings; absent ${times(a.absent)}` : `Present at all ${a.present + a.late} meetings`}${a.excused ? `, excused ${times(a.excused)}` : ''}.${days ? ` ${a.late ? `Late ${times(a.late)}: ${listWords(att.days.filter((x) => x.status === 'late').map((x) => longDate(x.date)).reverse())}.` : 'Never late.'}` : ''}`)}` : ''}`;
      const laterHtml = html`
          ${c.activities && later.length ? html`<h3>Later</h3>${later.map((x) => say(`${x.title} opens on ${longDate(x.opensAt)}, ${x.dueAt ? timeRange(x.opensAt.slice(11, 16), x.dueAt.slice(11, 16)) : time(x.opensAt.slice(11, 16))}.`))}` : ''}`;
      // One sheet per kind of line that opens it: the figure is that line's, the reason says why that line is there
      // (the work past its date, the work due, the days absent or late); the running grade is in the context.
      const late = todo.filter((x) => x.state !== 'due');
      const due = todo.filter((x) => x.state === 'due');
      const absentN = att ? att.days.filter((x) => x.status === 'absent').length : 0;
      const whyOf = {
        late: () => {
          if (!late.length) return '';
          const w = late[0];
          return `${late.length === 1 ? w.title : `${late.length} are past the due date. ${w.title}`} ${w.kind === 'quiz' ? 'closed' : 'was due'} ${longDate(w.dueAt)} and is not handed in${w.state === 'overdue' ? '; late work is still accepted' : ''}.`;
        },
        due: () => {
          if (!due.length) return '';
          const w = due[0];
          return `${due.length === 1 ? w.title : `${due.length} are due in the next week. The first, ${w.title},`} ${w.kind === 'quiz' ? 'closes' : 'is due'} ${longDate(w.dueAt)}, ${dueWords(daysBetween(T, w.dueAt.slice(0, 10)))}.`;
        },
        abs: () => (att ? attendanceWhy(label(s), att.days) : ''),
      };
      const make = (id, fig, title, kind) => panel({
        id, fig, title, why: whyOf[kind]?.() || '', whyLate: kind === 'late' || (kind === 'abs' && absentN >= d.absenceAlert),
        context: [g ? (g.percent != null ? `Running grade ${percent(g.percent)} on ${g.scored} of ${g.total} activities; passing is ${d.passingGrade}%.` : `Nothing is scored yet; passing is ${d.passingGrade}%.`) : '', [s.teacher?.name, [meets(s), s.room].filter(Boolean).join(', ')].filter(Boolean).join(' · ')].filter(Boolean).join(' '),
        body: kind === 'abs' ? html`${attendance(false)}${work}${laterHtml}` : html`${work}${attendance()}${laterHtml}`,
        foot: html`${btn(`${who}\u2019s ${c.views.includes('grades') ? 'grades' : c.views.includes('activities') ? 'activities' : 'attendance'}`, { href: `#/children/${c.student.id}/${c.views.includes('grades') ? 'grades' : c.views.includes('activities') ? 'activities' : 'attendance'}` })}${btn('Close', { second: true, attrs: 'data-close' })}`,
      });
      const more = [...wanted].filter(([, w]) => w.c === c && w.sectionId === s.id && w.kind !== 'cls')
        .map(([id, w]) => make(id, w.fig, `${w.title}, ${who} in ${label(s)}`, w.kind));
      return [make(clsId(c, s.id), g?.percent != null ? percent(g.percent) : todo.length ? String(todo.length) : '', `${who} in ${label(s)}, ${s.course.title}`, 'cls'), ...more];
    });
  });

  // Charts last: the dates come before the bars, so a phone shows them first; on a wide screen they still sit
  // beside the bars (css/styles.css, .lp-coming and .lp-grades).
  mount(el, dash(head0, grid(look, rail(...studentBlocks), comingBlock, gradeBlock), reqPanels, classPanels));
  return wireLayers(el, { query });
}

// The student's next class from the shared schedule (days without classes skipped, inside the term).
function nextMeeting(sections, d) {
  const closed = new Set(noClassRuns(d.events || [], d.today).flatMap((r) => {
    const out = [];
    for (let x = r.date; x <= r.until; x = addDaysTo(x, 1)) out.push(x);
    return out;
  }));
  for (let i = 0; i <= 14; i++) {
    const date = addDaysTo(d.today, i);
    if (closed.has(date) || (d.term?.startDate && date < d.term.startDate) || (d.term?.endDate && date > d.term.endDate)) continue;
    const day = new Date(`${date}T00:00:00Z`).getUTCDay();
    const found = sections.flatMap((s) => (s.meetings || []).filter((m) => m.day === day && (i > 0 || m.start > d.now.slice(11, 16))).map((m) => ({ date, start: m.start, section: s })))
      .sort((a, b) => a.start.localeCompare(b.start))[0];
    if (found) return found;
  }
  return null;
}

const ACT_STATE = {
  scored: (a) => badge(`Scored ${a.score}/${a.points}`, 'green'),
  'handed-in': (a) => badge(a.late ? 'Handed in late' : 'Handed in', 'blue'),
  'to-grade': () => badge('Handed in · being checked', 'blue'),
  due: (a) => badge(a.dueAt ? dueText(a.dueAt) : 'Open', 'amber'),
  overdue: () => badge('Late · still accepted', 'red'),
  missing: () => badge('Missing', 'red'),
  'not-open': (a) => badge(a.opensAt ? `Opens ${fmtDateTime(a.opensAt)}` : 'Not open yet', 'gray'),
  'before-enrolled': () => badge('Due before enrolling in the class', 'gray'),
  'in-class': () => badge('Done in class · not scored yet', 'gray'),
};

const TABS = {
  overview(d) {
    const s = d.summary;
    const classes = d.schedule || d.enrollment?.filter((e) => ['enrolled', 'completed'].includes(e.status)).map((e) => e.section) || d.grades?.filter((g) => g.class.term.id === d.termId).map((g) => g.class) || [];
    return html`
      ${figures(s)}
      ${s.alerts.length ? html`<section class="card"><h2>${icon('flag')} Worth a look</h2>${alertList(s.alerts)}</section>` : html`<div class="notice ok">${icon('checkCircle')}<p>Nothing needs attention this term.</p></div>`}
      ${classes.length ? html`<section class="card"><h2>${icon('book')} Classes this term</h2><div class="list">${classes.map((c) => html`<div class="list-item"><span class="item-ic">${icon('book', 16)}</span><span class="grow"><strong>${classLabel(c)} · ${c.course.title}</strong><small>${c.schedule || 'Schedule to be arranged'}${c.teacher ? ` · ${c.teacher.name}` : ''}${c.room ? ` · ${c.room}` : ''}</small></span></div>`)}</div></section>` : ''}
      <section class="card"><h2>${icon('lock')} What you can see</h2>${viewChips(d.views)}<p class="hint" style="margin-top:8px">Shared by the registrar’s office. Ask them to change it.</p></section>`;
  },
  enrollment(d) {
    if (!d.enrollment.length) return empty('No enrollment this term', 'No requests or classes for this term yet.');
    return html`<div class="card scroll-x"><table class="table">
      <thead><tr><th>Class</th><th>Schedule</th><th>Units</th><th>Status</th><th>Updated</th></tr></thead>
      <tbody>${d.enrollment.map((e) => html`<tr>
        <td><strong>${classLabel(e.section)}</strong><small>${e.section.course.title}${e.section.teacher ? ` · ${e.section.teacher.name}` : ''}</small></td>
        <td>${e.section.schedule || 'To be arranged'}${e.section.room ? html`<small>${e.section.room}</small>` : ''}</td>
        <td>${e.section.course.units}</td>
        <td>${statusBadge(e.status, e.statusLabel)}${e.position ? html`<small>#${e.position} on the waitlist</small>` : ''}${e.history.at(-1)?.note ? html`<small>${e.history.at(-1).note}</small>` : ''}</td>
        <td>${fmtDate((e.updatedAt || e.createdAt).slice(0, 10))}</td></tr>`)}</tbody>
      <tfoot><tr><td><strong>Enrolled units</strong></td><td></td><td><strong>${d.enrollment.filter((e) => ['enrolled', 'completed'].includes(e.status)).reduce((n, e) => n + e.section.course.units, 0)}</strong></td><td colspan="2"></td></tr></tfoot>
    </table></div>`;
  },
  schedule: (d) => timetable(d.schedule, { link: null }),
  grades(d) {
    if (!d.grades.length) return empty('No grades yet', 'Grades appear once the student is in a class.');
    const terms = [...new Set(d.grades.map((g) => g.class.term.name))];
    return html`${terms.map((t) => html`<h3>${t}</h3><div class="card scroll-x"><table class="table">
      <thead><tr><th>Class</th><th>Teacher</th><th>Running grade</th><th>Work done</th><th>Final grade</th></tr></thead>
      <tbody>${d.grades.filter((g) => g.class.term.name === t).map((g) => html`<tr>
        <td><strong>${classLabel(g.class)}</strong><small>${g.class.course.title} · ${g.class.course.units} units</small></td>
        <td>${g.class.teacher?.name || '—'}</td>
        <td><strong class="${g.percent != null && g.percent < d.passingGrade ? 'negative' : ''}">${pct(g.percent)}</strong></td>
        <td>${g.total ? `${g.done} of ${g.total}` : '—'}</td>
        <td>${gradeText(g.finalGrade, g.passed)}</td></tr>`)}</tbody>
    </table></div>`)}
    <p class="hint">The running grade counts scored work so far, weighted as the school sets. Passing: ${d.passingGrade}%. Teachers post the final grade.</p>`;
  },
  attendance(d) {
    if (!d.attendance.length) return empty('No classes this term', '');
    return html`<div class="cols">${d.attendance.map((a) => html`<section class="card">
      <div class="card-head"><h2>${classLabel(a.class)}</h2><strong>${pct(a.summary.rate)}</strong></div>
      <p class="muted small">${a.class.course.title} · ${a.summary.present} present · ${a.summary.late} late · ${a.summary.absent} absent · ${a.summary.excused} excused</p>
      ${a.days.length ? html`<div class="list">${a.days.slice(0, 8).map((x) => html`<div class="list-item"><span class="att-dot ${x.status}">${x.status[0].toUpperCase()}</span><span class="grow">${fmtDate(x.date, { weekday: 'short', month: 'short', day: 'numeric' })}</span>${statusBadge(x.status === 'absent' ? 'rejected' : x.status === 'late' ? 'pending' : 'completed', x.status)}</div>`)}</div>`
        : html`<p class="hint">${a.summary.present ? 'Present at every class taken so far.' : 'No attendance taken yet.'}</p>`}
    </section>`)}</div><p class="hint">Late counts as attended; excused days are left out of the rate.</p>`;
  },
  activities(d) {
    if (!d.activities.some((c) => c.items.length)) return empty('No activities yet', 'Assignments, quizzes and exams appear here once the teacher publishes them.');
    return html`${d.activities.filter((c) => c.items.length).map((c) => html`<section class="card">
      <h2>${classLabel(c.class)} <span class="muted small">${c.class.course.title}</span></h2>
      <div class="list">${c.items.map((a) => html`<div class="list-item"><span class="item-ic ${a.state === 'missing' || a.state === 'overdue' ? 'danger' : a.state === 'scored' ? 'ok' : ''}">${icon(a.kind === 'quiz' ? 'quiz' : 'task', 16)}</span>
        <span class="grow"><strong>${a.title}</strong><small>${[a.type, `${a.points} pts`, a.dueAt ? `${a.inClass ? 'done in class' : 'due'} ${fmtDateTime(a.dueAt)}` : '', a.submittedAt ? `handed in ${timeAgo(a.submittedAt)}` : ''].filter(Boolean).join(' · ')}</small></span>
        ${ACT_STATE[a.state](a)}</div>`)}</div>
    </section>`)}`;
  },
};

export async function childView(el, { id, tab }, query) {
  const d = await api.get(`/api/guardian/children/${id}${query.termId ? `?termId=${query.termId}` : ''}`);
  const tabs = ['overview', ...d.views];
  const active = tabs.includes(tab) ? tab : 'overview';
  const qs = query.termId ? `?termId=${query.termId}` : '';
  const label = (t) => (t === 'overview' ? 'Overview' : VIEW[t].label);
  mount(el, html`
    <nav class="crumbs" aria-label="Breadcrumb"><a href="#/home">Your students</a>${icon('chevronRight', 14)}<span class="cur">${d.student.name}</span></nav>
    <section class="card child-card">
      <div class="child-head">
        <span class="avatar lg">${initials(d.student.name)}</span>
        <div class="grow"><h1 style="margin:0">${d.student.name}</h1><p class="muted small">${studentLine(d.student)}${d.student.program ? ` · ${d.student.program.name}` : ''}</p></div>
        ${badge(d.relationship, 'brand')}
      </div>
      ${d.terms.length > 1 && active !== 'grades' ? html`<label class="field" style="max-width:320px;margin-top:10px"><span>Term</span><select id="term">${d.terms.map((t) => option(t.id, `${t.name}${t.current ? ' (current)' : ''}`, t.id === d.termId))}</select></label>` : ''}
    </section>
    <nav class="tabs" style="margin-top:16px">${tabs.map((t) => html`<a href="#/children/${id}/${t}${qs}" class="${t === active ? 'active' : ''}">${icon(TAB_ICON[t], 16)} ${label(t)}</a>`)}</nav>
    <div>${TABS[active](d)}</div>`);
  el.querySelector('#term')?.addEventListener('change', (e) => (location.hash = `#/children/${id}/${active}?termId=${e.target.value}`));
}

// Students: who is linked to them, and what each can see.
export async function myGuardiansView(el) {
  const list = await api.get('/api/my/guardians');
  mount(el, html`
    ${pageHead('Parents & guardians', 'People the registrar’s office has linked to your records, and what each of them can see. They can look, not change anything.')}
    ${list.length ? html`<div class="cols">${list.map((g) => html`<section class="card">
      <div class="child-head"><span class="avatar">${initials(g.name)}</span><div class="grow"><h2 style="margin:0">${g.name}</h2><p class="muted small">${g.relationship}${g.active ? '' : ' · account disabled'}</p></div></div>
      <p class="small" style="margin:12px 0 6px"><strong>Can see</strong></p>${viewChips(g.views)}
      <p class="hint" style="margin-top:10px">${g.lastViewedAt ? `Last looked ${timeAgo(g.lastViewedAt)}.` : 'Has not looked yet.'}</p>
    </section>`)}</div>`
      : empty('No one is linked to your records', 'If a parent or guardian should follow your enrollment and grades, the registrar’s office can link their account.')}
    <p class="hint" style="margin-top:14px">To change who can see your records, or what they see, contact the registrar’s office.</p>`);
}

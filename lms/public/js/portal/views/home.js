// Learn home: the day sheet (css/dashboard.css, js/dash.js). A student's sheet is "To do" by date with what each
// activity is worth in the margin, then what waits with the school; a teacher's is the student work waiting for
// her, with how long it has waited, and today's roll (taken in a side sheet). Parents and guardians: guardian.js.
import { api } from '../../api.js';
import { html, raw, mount, fmtDate, money } from '../../ui.js';
import { ctx } from '../../shell.js';
import { icon } from '../../icons.js';
import { formatTime } from '/shared/schedule.js';
import { has, isTeacher, classLabel } from '../common.js';
import { rollWords as rollWordsFor, meetsWords, monthsWords } from './home-words.js';
import {
  dash, head, grid, col, rail, sheet, group, line, empty, clear, passedOn, undoLine, block, say, stats, rows, dates, bars, btn, kv, panel,
  layerHref, wireLayers, ageWords, dueWords, dueTone, plural, daysBetween, focusResult, loadingSheet, failedSheet,
} from '../../dash.js';

export const activityHref = (a) => (a.kind === 'quiz' ? `#/quizzes/${a.id}` : `#/assignments/${a.id}`);

// Class tiles (My classes).
export function classTiles(classes, progress = {}) {
  return html`<div class="tiles">${classes.map((c) => {
    const p = progress[c.id];
    return html`<a class="tile" href="#/classes/${c.id}">
      <span class="code">${classLabel(c)}</span><strong>${c.course.title}</strong>
      <small>${c.schedule}${c.room ? ` · ${c.room}` : ''}</small>
      ${p && p.total ? html`<div class="progress" title="${p.done} of ${p.total} activities done"><i style="width:${Math.round((p.done / p.total) * 100)}%"></i></div><small>${p.done}/${p.total} activities done${p.percent != null ? ` · ${p.percent}%` : ''}</small>` : ''}
      <span class="meta"><span>${icon('user', 14)} ${isTeacher() ? `${c.taken} student${c.taken === 1 ? '' : 's'}` : c.teacher?.name || 'Teacher to be assigned'}</span><span>${c.course.units} units</span></span>
    </a>`;
  })}</div>`;
}

// News & events (portal and admin panel).
export const dateBox = (ymd) => {
  const d = new Date(`${ymd}T00:00:00`);
  return html`<div class="date-box"><b>${d.toLocaleDateString('en-PH', { month: 'short' })}</b><span>${d.getDate()}</span></div>`;
};
export const eventWhen = (e) => `${fmtDate(e.startDate)}${e.endDate && e.endDate !== e.startDate ? ` – ${fmtDate(e.endDate)}` : ''}${e.startTime ? ` · ${formatTime(e.startTime)}${e.endTime ? `–${formatTime(e.endTime)}` : ''}` : ''}`;

// ---------- words for dates and times (local 'YYYY-MM-DD' and 'YYYY-MM-DDTHH:MM' from the server) ----------
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dow = (ymd) => new Date(`${ymd.slice(0, 10)}T00:00:00Z`).getUTCDay();
const dayNo = (ymd) => Number(ymd.slice(8, 10));
const monthOf = (ymd) => MONTHS[Number(ymd.slice(5, 7)) - 1];
export const dayName = (ymd) => DAYS[dow(ymd)];
export const shortDay = (ymd) => DAYS[dow(ymd)].slice(0, 3);
export const dayMonth = (ymd) => `${dayNo(ymd)} ${monthOf(ymd)}`; // 22 November
export const longDate = (ymd) => `${dayName(ymd)} ${dayMonth(ymd)}`; // Tuesday 22 December
// The day of a due date or an opening in words: "Tuesday" within the week, else "Tuesday 22 December".
const dueDay = (today, ymd) => dayWord(today, ymd).replace(/^on /, '');
export const time = (hhmm) => formatTime(hhmm);
// 9:00 to 10:30 AM; 11:00 AM to 1:00 PM
export const timeRange = (a, b) => {
  const [x, y] = [time(a), time(b)];
  return x.slice(-2) === y.slice(-2) ? `${x.slice(0, -3)} to ${y}` : `${x} to ${y}`;
};
// today, tomorrow, yesterday, on Monday (this week), on Tuesday 22 December
export const dayWord = (today, ymd) => {
  const n = daysBetween(today, ymd.slice(0, 10));
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n === -1) return 'yesterday';
  if (n < -1 && n > -7) return `on ${dayName(ymd)}`;
  if (n > 1 && n < 7) return `on ${dayName(ymd)}`;
  return `on ${longDate(ymd)}`;
};
// When something was posted: "posted today", "posted yesterday", "posted 13 December" (never "N days ago").
export const postedWords = (today, ymd) => {
  const n = daysBetween(ymd.slice(0, 10), today);
  return n <= 0 ? 'posted today' : n === 1 ? 'posted yesterday' : `posted ${dayMonth(ymd)}`;
};
// A class's meeting times in words ("Monday and Wednesday, 9:00 to 10:30 AM"), or the stored line when it has none.
export const meets = (s) => (s?.meetings?.length ? meetsWords(s.meetings) : s?.schedule || '');
// The month a block's gold dates fall in, said once in its head ("Coming up · December"): the numerals show the weekday.
export const monthTotal = (rows) => monthsWords(rows.map((r) => r.date));
// The head, the same line while the page reads, when it cannot be read and once it has (as Admin's dashboard):
// built before the read from what the browser knows, role · campus · term · as of the time it was drawn.
export const learnHead = (role) => {
  const t = new Date();
  const now = `${localDay(t)}T${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
  return {
    title: `${greeting(now)}, ${ctx.user.name.split(' ')[0]}`,
    context: [role, ctx.info?.campusName, ctx.info?.branding?.termName, asOf(now)].filter(Boolean).join(' · '),
  };
};
const numberWord = (n) => (['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'][n] || String(n));
export const pct = (n) => `${Number(n).toLocaleString('en-PH', { maximumFractionDigits: 1 })}%`;
export const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
export const listWords = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
export const shortId = (id) => String(id).replace(/[^a-z0-9]/gi, '').slice(0, 10);
export const greeting = (now) => {
  const h = Number(now.slice(11, 13));
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
};
// "as of 8:40 AM, Thursday 17 December"
export const asOf = (now) => `as of ${time(now.slice(11, 16))}, ${longDate(now)}`;

// Days without classes, merged when they follow each other: [{ date, until, titles }]
export function noClassRuns(events = [], from, to) {
  const days = events.filter((e) => e.noClasses).flatMap((e) => {
    const out = [];
    for (let d = e.startDate; d <= (e.endDate || e.startDate); d = shift(d, 1)) out.push({ date: d, title: e.title });
    return out;
  }).filter((x) => x.date >= from && (!to || x.date <= to)).sort((a, b) => a.date.localeCompare(b.date));
  const runs = [];
  for (const x of days) {
    const last = runs.at(-1);
    if (last && (last.until === x.date || shift(last.until, 1) === x.date)) {
      last.until = x.date;
      if (!last.titles.includes(x.title)) last.titles.push(x.title);
    } else runs.push({ date: x.date, until: x.date, titles: [x.title] });
  }
  return runs;
}
function shift(ymd, n) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
// A run of days without classes as a date row: "No classes", "Thursday and Friday, Christmas Eve and Christmas Day".
export const noClassRow = (r, title = 'No classes') => ({
  date: r.date,
  title,
  detail: `${r.until !== r.date ? `${dayName(r.date)}${daysBetween(r.date, r.until) === 1 ? ' and ' : ' to '}${dayName(r.until)}, ` : ''}${listWords(r.titles)}`,
});

// ---------- the view ----------
export async function homeView(el) {
  let layers = null;
  let unwire = null;
  let flash = null; // the undo line a saved roll leaves on the sheet
  let afterClose = null; // what to do once a side sheet has closed (and the address has caught up)
  async function render() {
    const d = await api.get('/api/home');
    layers?.();
    unwire?.();
    const top = learnHead(isTeacher() ? 'Teacher' : 'Student');
    const view = isTeacher() ? teacherHome(d, flash, top) : studentHome(d, top);
    mount(el, view.page);
    layers = wireLayers(el, {
      query: Object.fromEntries(new URLSearchParams(location.hash.split('?')[1] || '')),
      load: view.load || {},
      onClose: () => {
        const next = afterClose;
        afterClose = null;
        next?.();
      },
    });
    // After an action in a side sheet: close it first (Back's step is taken back), then draw the page again.
    const closeThen = (fn) => {
      afterClose = fn;
      layers.close();
    };
    unwire = view.wire?.(el, { refresh: render, setFlash: (f) => (flash = f), closeThen }) || null;
  }
  // While the page reads (after a moment, so a quick read does not flicker), and when it cannot be read: the head
  // stays (the same line as once the page is read, learnHead) and the sheet says so.
  const { title, context } = learnHead(isTeacher() ? 'Teacher' : 'Student');
  const slow = setTimeout(() => !el.childElementCount && mount(el, loadingSheet(title, { context, sheetTitle: isTeacher() ? 'Waiting for you' : 'To do' })), 150);
  try {
    await render();
  } catch (err) {
    if (err?.status === 401) throw err; // signed out: the app frame asks to sign in again
    // Plain words only: a server's own message is not for a student or a teacher.
    mount(el, failedSheet(title, err?.status ? '' : 'ATLAS could not reach the server', { context, sheetTitle: isTeacher() ? 'Waiting for you' : 'To do' }));
    return () => {};
  } finally {
    clearTimeout(slow);
  }
  return () => {
    layers?.();
    unwire?.();
  };
}

// ================= Student =================
function studentHome(d, top) {
  const T = d.today;
  const now = d.now;
  const cls = (id) => d.classes.find((c) => c.id === id);
  const me = d.me || {};

  // The head: where to be next.
  const nowClass = d.todays.find((m) => m.start <= now.slice(11) && m.end > now.slice(11));
  const next = d.meetings.find((m) => m !== nowClass && (m.date > T || m.start > now.slice(11)));
  const where = (m) => (cls(m.sectionId)?.room ? `, ${cls(m.sectionId).room}` : '');
  const nextLine = nowClass
    ? html`Now: <b>${classLabel(cls(nowClass.sectionId))}</b> until <b>${time(nowClass.end)}</b>${where(nowClass)}`
    : next
      ? html`${next.date === T ? '' : d.todays.length ? 'No more classes today. ' : 'No classes today. '}Next: <b>${classLabel(cls(next.sectionId))}</b>, ${next.date === T ? 'at' : `${dayWord(T, next.date)} at`} <b>${time(next.start)}</b>${where(next)}`
      : '';

  // ----- To do -----
  const until = (a) => daysBetween(T, a.dueAt.slice(0, 10));
  const quizBits = (a) => [a.quiz?.timeLimit ? `${a.quiz.timeLimit} minutes` : 'no time limit', a.quiz?.attempts ? plural(a.quiz.attempts, 'attempt') : 'any number of attempts'];
  const what = (a) => (a.kind === 'quiz' ? ['quiz', ...quizBits(a)].join(', ') : `${(a.typeName || 'activity').toLowerCase()} to hand in`);
  const panelId = (a) => `act-${shortId(a.id)}`;
  const late = d.due.filter((a) => a.overdue);
  const dated = d.due.filter((a) => !a.overdue && a.dueAt);
  const dueLine = (a) => line({
    fig: plural(a.points, 'point'), title: a.title, where: classLabel(a.class), detail: what(a), opens: panelId(a),
    // One rule for due dates on every dashboard (dueTone): due today or past is late (red, in words), within a week
    // soon (amber). Under the "Late" caption the age is said once: "3 days", "was due Tuesday".
    when: a.overdue ? ageWords(-until(a)) : a.dueAt ? (until(a) === 0 ? 'due today' : dueWords(until(a))) : 'open now',
    whenNote: a.dueAt ? `${a.overdue ? 'was due' : a.kind === 'quiz' ? 'closes' : 'due'} ${until(a) === 0 && !a.overdue ? 'at' : `${dueDay(T, a.dueAt)},`} ${time(a.dueAt.slice(11, 16))}` : 'no due date',
    tone: a.overdue ? 'late' : a.dueAt ? dueTone(until(a)) : '',
  });
  const notOpen = d.upcoming.map((a) => line({
    fig: plural(a.points, 'point'), title: a.title, where: classLabel(a.class), quiet: true, one: true, href: activityHref(a),
    detail: [...(a.kind === 'quiz' ? quizBits(a) : [(a.typeName || 'activity').toLowerCase()]), 'not open yet'].join(', ').replace(/, not open yet$/, ' · not open yet'),
    when: dueWords(daysBetween(T, a.opensAt.slice(0, 10))), whenNote: `opens ${dueDay(T, a.opensAt)}, ${time(a.opensAt.slice(11, 16))}`,
  }));
  const week = dated.filter((a) => until(a) <= 7);
  const later = [...d.due.filter((a) => !a.overdue && (!a.dueAt || until(a) > 7))];
  const points = d.due.reduce((s, a) => s + (Number(a.points) || 0), 0);
  const sum = d.due.length ? `${plural(d.due.length, 'activity', 'activities')}, ${plural(points, 'point')} · ${late.length ? `${late.length} late` : 'nothing is late'}` : '';

  // ----- With the school -----
  const toPay = [];
  const waitFor = [];
  for (const r of d.documents || []) {
    const age = daysBetween(r.createdAt ? localDay(r.createdAt) : T, T);
    const name = `${r.typeLabel}${r.copies > 1 ? `, ${r.copies} copies` : ''}`;
    if (r.status === 'requested') {
      toPay.push(line({
        fig: money(r.order?.total ?? r.fee), title: `${name}: pay at the cashier`, where: 'Registrar', one: true, href: '/academic/#/me/requests',
        detail: r.order ? `order of payment ${r.order.no} · prepared once you pay` : 'the registrar issues the order of payment', when: ageWords(age), whenNote: 'since you asked',
      }));
    } else if (r.status === 'ready') {
      toPay.push(line({ fig: '', title: `${name}: ready for release`, where: 'Registrar', one: true, href: '/academic/#/me/requests', detail: `${r.refNo} · claim it at the registrar's office`, when: ageWords(age), whenNote: 'since you asked' }));
    } else {
      waitFor.push(line({ fig: '', title: `${name}: ${r.statusLabel.toLowerCase()}`, where: 'Registrar', quiet: true, one: true, href: '/academic/#/me/requests', detail: `${r.refNo} · the registrar prepares it next`, when: ageWords(age), whenNote: 'since you asked' }));
    }
  }
  if (d.fees?.assessed && d.fees.balance > 0) {
    toPay.unshift(line({
      fig: money(d.fees.balance), title: 'Tuition and fees: pay at the cashier', where: 'Cashier', one: true, href: '/academic/#/me/assessment',
      detail: `${d.fees.statusLabel}${d.fees.order ? ` · order of payment ${d.fees.order.no}` : ''}`, when: d.fees.paid ? `${money(d.fees.paid)} paid` : '',
    }));
  }
  for (const e of d.requests) {
    const age = daysBetween(localDay(e.createdAt), T);
    const s = e.section;
    waitFor.push(line({
      fig: `${plural(s.course.units, 'unit')}`, title: `${s.course.code} ${s.name}: your enrollment request`, where: 'Registrar', quiet: true, one: true, href: '#/enroll/mine',
      detail: `${s.course.title}${meets(s) ? `, ${meets(s)}` : ''} · ${e.status === 'waitlisted' ? `number ${e.position} on the waitlist` : 'with the registrar'}${age >= 14 ? ', more than two weeks' : ''}`,
      // Red only past the rule the line states (more than two weeks), and the age says what it counts from.
      when: ageWords(age), whenNote: `since ${dayMonth(localDay(e.createdAt))}`, tone: age >= 14 ? 'late' : '', said: age >= 14 ? 'Waiting more than two weeks' : null,
    }));
  }
  const checkingBy = Object.entries(groupBy(d.checking || [], (x) => x.sectionId));
  for (const [id, items] of checkingBy) {
    const c = cls(id);
    waitFor.push(line({
      fig: plural(items.length, 'item'), title: 'Handed in, being checked', where: c ? classLabel(c) : '', quiet: true, one: true, href: `#/classes/${id}/activities`,
      detail: listWords(items.map((x) => x.title)), when: c?.teacher ? `with ${c.teacher.name}` : '',
    }));
  }
  const schoolIntro = toPay.length && waitFor.length
    ? html`<strong>${numberWord(toPay.length)} thing${toPay.length === 1 ? ' is' : 's are'} yours to do; the rest you only wait for.</strong> With the school:`
    : toPay.length ? html`<strong>${numberWord(toPay.length)} thing${toPay.length === 1 ? ' is' : 's are'} yours to do.</strong> With the school:`
      : html`<strong>Nothing here is yours to do.</strong> With the school:`;

  const nothing = !d.due.length && !d.upcoming.length;
  const nextThing = next ? ` Your next class is ${classLabel(cls(next.sectionId))}, ${dayWord(T, next.date)} at ${time(next.start)}.` : '';
  const todo = sheet({ title: 'To do', sum, amounts: true },
    group('Late: still accepted', late.map(dueLine), { late: true }),
    group('Due in the next week', week.map(dueLine)),
    group(week.length || late.length ? 'Later' : 'Coming up', [...later.map(dueLine), ...notOpen]),
    nothing && !d.classes.length ? empty('You are not in a class this term.', has('enrollment') ? html` <a href="#/enroll">Enrollment</a> shows the classes you can ask for.` : ' The registrar enrolls you in your classes.') : '',
    nothing && d.classes.length ? empty('Nothing to do.', `${has('assignments') ? ' No activity is open in your classes.' : ''}${nextThing}`) : '',
    passedOn(schoolIntro, [...toPay, ...waitFor]));

  // ----- How you're doing -----
  const figs = [];
  const words = [];
  if (d.average !== undefined) {
    figs.push({ value: d.average == null ? '—' : pct(d.average), label: 'running grade' });
    if (d.average == null) words.push('No work is scored yet.');
    else if (d.lastTerm) {
      const diff = Math.round((d.average - d.lastTerm.average) * 10) / 10;
      words.push(diff === 0 ? `The same as last term's ${pct(d.lastTerm.average)}.` : `${diff > 0 ? 'Up' : 'Down'} ${plural(Math.abs(diff), 'point')} from last term's ${pct(d.lastTerm.average)}.`);
    }
  }
  if (d.attendance) {
    const a = d.attendance;
    figs.push({ value: a.rate == null ? '—' : `${a.rate}%`, label: 'attendance' });
    if (!a.meetings) words.push('No attendance is taken yet.');
    else if (!a.absent && !a.late) words.push(`Present at all ${a.meetings} meetings, never late.`);
    else words.push(`Present at ${a.present + a.late} of ${a.meetings} meetings${a.late ? `, late ${times(a.late)}` : ''}${a.absent ? `, absent ${times(a.absent)}` : ''}.`);
  }
  if (d.fees?.assessed) {
    figs.push({ value: money(d.fees.balance), label: 'to pay this term' });
    const units = d.classes.reduce((n, c) => n + (Number(c.course.units) || 0), 0);
    const inProgram = me.program ? ` in ${`${me.program} ${me.yearLevel || ''}`.trim()}` : '';
    if (d.fees.net === 0 && d.fees.fhe > 0) words.push(`Tuition is free, and you are ${d.fees.statusLabel.toLowerCase()}${inProgram} for ${plural(units, 'unit')}.`);
    else words.push(`${d.fees.statusLabel}${inProgram} for ${plural(units, 'unit')}.`);
  } else if (d.fees && d.classes.length) words.push(`${d.fees.statusLabel}.`);
  const how = figs.length ? block({ title: 'How you\u2019re doing', id: 'how-h', link: has('grades') ? { href: '#/grades', label: 'Grades' } : null },
    stats(figs, { three: figs.length === 3 }), words.length ? say(words.join(' ')) : '') : '';

  // ----- Coming up: classes, days without classes, school dates, what opens -----
  const horizon = shift(T, 14);
  const seen = new Set();
  const up = [];
  for (const m of d.meetings) {
    if (m.date > shift(T, 7) || seen.has(m.sectionId) || m === nowClass) continue;
    seen.add(m.sectionId);
    const c = cls(m.sectionId);
    const again = d.meetings.find((x) => x.sectionId === m.sectionId && x.date > m.date && daysBetween(m.date, x.date) < 7);
    up.push({ date: m.date, title: `${classLabel(c)}, ${c.course.title}`, detail: html`${daysBetween(T, m.date) <= 1 ? `${dayWord(T, m.date)} · ` : ''}${timeRange(m.start, m.end)}${c.room ? `, ${c.room}` : ''}${again ? ` · again on ${dayName(again.date)}` : ''}` });
  }
  for (const r of noClassRuns(d.events || [], T, horizon)) up.push(noClassRow(r));
  for (const e of (d.events || []).filter((x) => !x.noClasses && x.startDate <= horizon)) up.push({ date: e.startDate < T ? T : e.startDate, title: e.title, detail: [e.endDate && e.endDate !== e.startDate ? `to ${longDate(e.endDate)}` : '', e.startTime ? timeRange(e.startTime, e.endTime || e.startTime) : '', e.location].filter(Boolean).join(' · ') });
  for (const a of d.upcoming.filter((x) => x.opensAt.slice(0, 10) <= horizon)) up.push({ date: a.opensAt.slice(0, 10), title: `${a.title} opens`, detail: `${classLabel(a.class)} · at ${time(a.opensAt.slice(11, 16))}` });
  const coming = up.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5).map((x) => ({ ...x, sub: shortDay(x.date) }));
  const comingBlock = coming.length ? block({ title: 'Coming up', total: monthTotal(coming), id: 'up-h', link: has('schedule') ? { href: '#/schedule', label: 'Schedule' } : has('calendar') ? { href: '#/calendar', label: 'Calendar' } : null }, dates(coming)) : '';

  // ----- From your teachers -----
  const ann = (d.announcements || []).slice(0, 2);
  const teachers = has('announcements') && ann.length ? block({ title: 'From your teachers', id: 'ann-h', link: has('news') ? { href: '#/news', label: 'School news' } : null },
    rows(ann.map((a) => ({ title: a.title, href: `#/classes/${a.sectionId}/announcements`, detail: [a.class ? classLabel(a.class) : '', a.authorName, postedWords(T, localDay(a.createdAt)), a.body?.length <= 60 ? `${a.body[0].toLowerCase()}${a.body.slice(1).replace(/\.$/, '')}` : ''].filter(Boolean).join(' · ') })))) : '';

  // ----- Your classes -----
  const graded = d.classes.filter((c) => d.progress[c.id]?.percent != null);
  const below = graded.filter((c) => d.progress[c.id].percent < d.passingGrade);
  const classBars = d.classes.length || d.requests.length ? block({ title: 'Your classes', total: has('grades') ? 'running grade' : '', id: 'cls-h', span: 't-s8', link: has('grades') ? { href: '#/grades', label: 'Grades' } : { href: '#/classes', label: 'My classes' } },
    has('grades') ? say(`Passing is ${d.passingGrade}%. ${!graded.length ? 'No class has scored work yet.' : below.length ? `${listWords(below.map(classLabel))} ${below.length === 1 ? 'is' : 'are'} below it.` : graded.length === 1 ? 'Your class with scores is above it.' : `${graded.length === 2 ? 'Both' : 'All'} classes with scores are above it.`}`) : '',
    html`<div style="margin-top:14px">${bars([
      ...d.classes.map((c) => {
        const p = d.progress[c.id] || {};
        return { label: html`<a class="t-link" href="#/classes/${c.id}">${classLabel(c)}</a>`, detail: `· ${c.course.title}${p.total ? ` · ${p.scored ?? 0} of ${p.total} scored` : ''}`, value: p.percent ?? 0, shown: p.percent != null ? pct(p.percent) : 'no score yet', none: p.percent == null };
      }),
      ...d.requests.map((e) => ({ label: `${e.section.course.code} ${e.section.name}`, detail: `· ${e.section.course.title} · ${e.status === 'waitlisted' ? 'on the waitlist' : 'waiting for the registrar'}`, value: 0, shown: 'not enrolled yet', none: true })),
    ], { max: 100 })}</div>`,
    has('grades') ? say('The running grade counts the work scored so far. Your teachers give the final grade.') : '') : '';

  // ----- Side sheets: one per activity to do -----
  const panels = d.due.map((a) => activityPanel(a, d, panelId(a)));

  const page = dash(
    head({ ...top, actions: nextLine ? html`<span class="t-clock">${nextLine}</span>` : '' }),
    grid(col(todo, classBars), rail(how, comingBlock, teachers)),
    panels);
  return { page };
}

// What a student wants to know before starting: questions, time, attempts, results, weight; then the class's scores.
function activityPanel(a, d, id) {
  const T = d.today;
  const c = a.class;
  const quiz = a.kind === 'quiz';
  const days = a.dueAt ? daysBetween(T, a.dueAt.slice(0, 10)) : null;
  const closes = a.dueAt ? `${quiz ? 'Closes' : 'Due'} on ${longDate(a.dueAt)} at ${time(a.dueAt.slice(11, 16))}${days > 0 ? `, ${dueWords(days)}` : days === 0 ? ', today' : ''}.` : 'No due date.';
  const lateRule = a.overdue ? ' It is past the due date; late work is still accepted.' : quiz ? ' It cannot be taken late.' : a.allowLate ? ' Late work is accepted.' : ' It cannot be handed in late.';
  const results = { immediately: 'Shown as soon as you finish', after_close: a.dueAt ? `Shown after it closes, ${longDate(a.dueAt)}` : 'Shown after it closes', never: 'Your teacher shares them' }[a.quiz?.showResults] || '';
  const weight = a.weight ? `${a.typeName || 'This type'}, ${a.weight}% of the class grade` : a.typeName;
  const scores = d.scores?.[a.sectionId];
  const percent = d.progress[a.sectionId]?.percent;
  const body = html`
    <h3>What it is</h3>
    ${kv([
      quiz && a.questionCount ? ['Questions', String(a.questionCount)] : null,
      quiz ? ['Time', a.quiz?.timeLimit ? `${a.quiz.timeLimit} minutes, from the moment you start` : 'No time limit'] : null,
      quiz ? ['Attempts', a.quiz?.attempts ? `${a.quiz.attempts}${a.quiz.attempts > 1 ? ': your best score counts' : ''}${a.attemptsUsed ? ` · ${a.attemptsUsed} used` : ''}` : 'As many as you like: your best score counts'] : null,
      ['Points', String(a.points)],
      quiz && results ? ['Results', results] : null,
      weight ? ['Counts as', weight] : null,
    ])}
    ${scores ? html`<h3>Your scores in ${classLabel(c)} so far${percent != null ? ` · ${pct(percent)}` : ''}</h3>
      ${scores.length ? rows(scores.map((s) => ({ title: s.title, detail: `${s.typeName}${s.inClass ? ', done in class' : ''}`, n: `${s.score} of ${s.points}` }))) : say('Nothing is scored yet in this class.')}` : ''}`;
  return panel({
    id, fig: plural(a.points, 'point'), title: a.title, why: `${closes}${lateRule}`, whyLate: a.overdue,
    context: [`${classLabel(c)}, ${c.course.title}`, c.teacher?.name].filter(Boolean).join(' · '),
    body,
    foot: html`${btn(quiz ? (a.inProgress ? 'Go on with the quiz' : 'Start the quiz') : 'Open and hand in', { href: activityHref(a) })}${btn('Open the class', { href: `#/classes/${a.sectionId}`, second: true })}`,
  });
}

// ================= Teacher =================
function teacherHome(d, flash, top) {
  const T = d.today;
  const now = d.now;
  const hhmm = now.slice(11, 16);
  const cls = (id) => d.classes.find((c) => c.id === id);
  const minutes = (a, b) => (Number(b.slice(0, 2)) * 60 + Number(b.slice(3, 5))) - (Number(a.slice(0, 2)) * 60 + Number(a.slice(3, 5)));

  // ----- Submissions to grade, by class -----
  const bySection = groupBy(d.toGrade, (a) => a.sectionId);
  const grading = Object.entries(bySection).map(([id, list]) => {
    const oldest = [...list].filter((a) => a.since).sort((a, b) => a.since.localeCompare(b.since))[0];
    return { id, list: [...list].sort((a, b) => (a.since || '9').localeCompare(b.since || '9')), waiting: list.reduce((n, a) => n + a.waiting, 0), oldest, age: oldest ? daysBetween(oldest.since, T) : 0 };
  }).sort((a, b) => b.age - a.age);
  const gradeId = (g) => `grade-${shortId(g.id)}`;
  const gradeLine = (g) => {
    const c = cls(g.id);
    const one = g.list.length === 1;
    return line({
      fig: g.waiting, title: g.waiting === 1 ? 'Submission to grade' : 'Submissions to grade', where: classLabel(c), opens: gradeId(g),
      // The age counts from the first hand-in still waiting, and the note says so ("since 23 November").
      detail: one ? g.list[0].title : `in ${g.list.length} activities${g.oldest ? `, ${g.oldest.title} waiting longest` : ''}`,
      when: g.oldest ? ageWords(g.age) : '', whenNote: g.oldest ? `since ${dayMonth(g.oldest.since)}` : '', tone: g.age >= 14 ? 'late' : '', said: g.age >= 14 ? '' : null,
    });
  };
  const lateGrading = grading.filter((g) => g.age >= 14);
  const otherGrading = grading.filter((g) => g.age < 14);

  // ----- Today's rolls -----
  const rollId = (r) => `roll-${shortId(r.sectionId)}`;
  const untaken = (d.rolls || []).filter((r) => !r.taken && r.students);
  const rollTone = (r) => {
    const before = minutes(hhmm, r.start);
    return (r.start <= hhmm && r.end > hhmm) || (before > 0 && before <= 60) ? 'soon' : before <= 0 ? 'late' : '';
  };
  const rollLine = (r) => {
    const c = cls(r.sectionId);
    const before = minutes(hhmm, r.start);
    const during = r.start <= hhmm && r.end > hhmm;
    const when = during ? 'now' : before > 0 ? (before <= 90 ? `in ${plural(before, 'minute')}` : `at ${time(r.start)}`) : `ended at ${time(r.end)}`;
    return line({
      fig: r.students, title: 'Students to mark on the roll', where: classLabel(c),
      // Dates in full ("last taken 15 December"), as on the ATLAS home.
      detail: `${c.course.title}, ${timeRange(r.start, r.end)}${c.room ? ` in ${c.room}` : ''}${r.lastDate ? ` · last taken ${dayMonth(r.lastDate)}` : ' · not taken yet this term'}`,
      when, tone: rollTone(r),
      // The first roll on the sheet is the primary button; the others are secondary.
      action: btn('Take attendance', { href: layerHref(rollId(r)), second: untaken.indexOf(r) > 0, attrs: `data-opens="${rollId(r)}" aria-haspopup="dialog"` }),
    });
  };
  // A roll whose class has ended is late (under "Late", as on the ATLAS home); one starting within the hour or
  // running is "Now"; later today, "Today".
  const lateRolls = untaken.filter((r) => rollTone(r) === 'late');
  const dayRolls = untaken.filter((r) => rollTone(r) !== 'late');
  const soonRoll = dayRolls.some((r) => rollTone(r) === 'soon');

  // ----- Missed rolls this week, scores to enter, drafts -----
  const missed = Object.entries(groupBy(d.missedRolls || [], (m) => m.sectionId)).map(([id, list]) => line({
    fig: list.length, title: list.length === 1 ? 'Roll not taken' : 'Rolls not taken', where: classLabel(cls(id)), href: `#/classes/${id}/attendance`,
    detail: listWords(list.map((m) => `${dayName(m.date)} ${dayMonth(m.date)}`)), when: ageWords(daysBetween(list[0].date, T)), whenNote: `since ${dayMonth(list[0].date)}`,
  }));
  const toScore = (d.activities || []).filter((a) => a.inClass && a.dueAt && a.dueAt <= now && a.scored < a.students).map((a) => line({
    fig: a.students - a.scored, title: 'Scores to enter for work done in class', where: classLabel(cls(a.sectionId)), href: activityHref(a),
    detail: `${a.title} · ${a.scored} of ${plural(a.students, 'student')} ${a.scored === 1 ? 'has' : 'have'} a score`, when: ageWords(daysBetween(a.dueAt.slice(0, 10), T)), whenNote: `done ${dayMonth(a.dueAt)}`,
  }));
  // Drafts: the due words first, the date under them ("in 20 days", "due 6 January"); the one due-date rule
  // (dueTone) colours them, and one due today or past goes under "Late" ("3 days", "due 14 December").
  const draftList = Object.entries(groupBy(d.drafts || [], (x) => x.sectionId)).map(([id, all]) => {
    const list = all.slice().sort((a, b) => String(a.dueAt || '9').localeCompare(String(b.dueAt || '9')));
    const left = list[0].dueAt ? daysBetween(T, list[0].dueAt.slice(0, 10)) : null;
    const tone = left == null ? '' : dueTone(left);
    return {
      tone,
      line: line({
        fig: list.length, title: list.length === 1 ? 'Draft to publish' : 'Drafts to publish', where: classLabel(cls(id)),
        href: list.length === 1 ? (list[0].kind === 'quiz' ? `#/quizzes/${list[0].id}/edit` : `#/assignments/${list[0].id}`) : `#/classes/${id}/activities`,
        detail: `${list.length === 1 ? `${list[0].title}, ${plural(list[0].points, 'point')}` : listWords(list.map((x) => x.title))} · students cannot see ${list.length === 1 ? 'it' : 'them'} yet`,
        when: left == null ? '' : left < 0 ? ageWords(-left) : left === 0 ? 'due today' : dueWords(left),
        whenNote: left == null || left === 0 ? '' : `due ${dayMonth(list[0].dueAt)}`, tone,
      }),
    };
  });
  const drafts = draftList.filter((x) => x.tone !== 'late').map((x) => x.line);
  const lateDrafts = draftList.filter((x) => x.tone === 'late').map((x) => x.line);

  // ----- Grade sheets -----
  const sheets = d.gradeSheets || [];
  const open = sheets.filter((s) => ['none', 'draft', 'returned'].includes(s.status));
  const termEnded = d.term?.endDate && T > d.term.endDate;
  const sheetLine = open.length ? line({
    fig: open.length, title: open.length === 1 ? 'Grade sheet to submit' : 'Grade sheets to submit', quiet: !termEnded, one: true, href: '/academic/#/grade-sheets',
    detail: `${listWords(open.map((s) => classLabel(cls(s.sectionId))))} · ${sheets.length - open.length ? `${sheets.length - open.length} of ${sheets.length} submitted` : 'none submitted'}`,
    // The due words first, the date under them ("in 100 days", "term ends 27 March").
    when: d.term?.endDate ? (termEnded ? ageWords(daysBetween(d.term.endDate, T)) : dueWords(daysBetween(T, d.term.endDate))) : '',
    whenNote: d.term?.endDate ? `term ${termEnded ? 'ended' : 'ends'} ${dayMonth(d.term.endDate)}` : '',
  }) : '';

  const waiting = [...otherGrading.map(gradeLine), ...missed, ...toScore, ...drafts];
  const nothing = !lateGrading.length && !untaken.length && !lateDrafts.length && !waiting.length && !(termEnded && sheetLine);
  const next = d.meetings.find((m) => m.date > T || m.start > hhmm);
  const toGradeTotal = d.toGrade.reduce((n, a) => n + a.waiting, 0);
  const sum = [toGradeTotal ? `${plural(toGradeTotal, 'submission')} to grade` : '', `${d.todays.length ? plural(d.todays.length, 'class', 'classes') : 'no class'} today`].filter(Boolean).join(' · ');
  const flashLine = flash ? undoLine(flash.text, raw('<button type="button" class="t-link" data-undo>Undo</button>')) : '';
  // Captions as on the ATLAS home: "Late" (a roll whose class has ended, a draft past its date) and "Late: waiting
  // more than two weeks" (submissions, with the rule); a saved roll's result line sits at the top of the sheet.
  const body = sheet({ title: 'Waiting for you', sum },
    flash ? group('', [flashLine]) : '',
    group('Late', [...lateRolls.map(rollLine), ...lateDrafts], { late: true }),
    group('Late: waiting more than two weeks', lateGrading.map(gradeLine), { late: true }),
    group(soonRoll ? 'Now' : 'Today', dayRolls.map(rollLine)),
    group('Waiting', waiting),
    nothing ? empty('Nothing waits for you.', next ? ` Your next class is ${classLabel(cls(next.sectionId))}, ${dayWord(T, next.date)} at ${time(next.start)}.` : d.classes.length ? ' No class is coming up this term.' : ' You teach no class this term. The registrar assigns teachers to classes.') : '',
    sheetLine && !termEnded ? passedOn(html`<strong>No grade sheet is due yet.</strong> The term ends on ${longDate(d.term.endDate)}:`, [sheetLine]) : '',
    sheetLine && termEnded ? group('', [sheetLine]) : '',
    !open.length && sheets.length ? clear(`Every grade sheet this term is submitted.`) : '');

  // ----- Today -----
  const todayRows = d.todays.map((m) => {
    const c = cls(m.sectionId);
    const t = time(m.start);
    return { day: t.slice(0, -3), sub: t.slice(-2), time: true, done: m.end <= hhmm, title: `${classLabel(c)} · ${c.course.title}`, detail: [`until ${time(m.end)}`, c.room, plural(c.taken, 'student')].filter(Boolean).join(' · ') };
  });
  const rollWords = rollWordsFor({ classes: d.classes, rolls: d.rolls, missedRolls: d.missedRolls || [], untaken });
  const todayBlock = block({ title: 'Today', total: !todayRows.length && next ? monthsWords([next.date]) : '', id: 'today-h', link: has('schedule') ? { href: '#/schedule', label: 'Schedule' } : null },
    todayRows.length ? dates(todayRows) : next ? dates([{ date: next.date, sub: shortDay(next.date), title: `${classLabel(cls(next.sectionId))} · ${cls(next.sectionId).course.title}`, detail: `${dayWord(T, next.date).replace(/^on /, '')} · ${timeRange(next.start, next.end)}${cls(next.sectionId).room ? `, ${cls(next.sectionId).room}` : ''}` }]) : '',
    say(`${todayRows.length ? (todayRows.length === 1 ? 'Your only class today.' : `${plural(todayRows.length, 'class', 'classes')} today.`) : next ? 'No classes today; your next one is above.' : 'No classes today.'} ${rollWords}`.trim()));

  // ----- Your students -----
  const am = d.attendanceMonth;
  const below = (d.standing || []).flatMap((s) => s.below.map((b) => ({ ...b, sectionId: s.sectionId })));
  const unscored = (d.standing || []).filter((s) => s.students > s.scored);
  const studentStats = [];
  if (am) studentStats.push(html`<div><span class="t-val">${am.rate == null ? '—' : pct(am.rate)}</span><p class="t-say">${am.marks ? `present this month: ${am.absent ? plural(am.absent, 'absence') : 'no absences'} and ${am.late ? `${am.late} late` : 'nobody late'} in ${am.marks} marks` : 'no attendance taken this month'}</p></div>`);
  if (d.standing && d.standing.some((s) => s.students)) studentStats.push(html`<div><span class="t-val">${below.length}</span><p class="t-say">below the passing ${d.passingGrade}%${below.length ? `: ${below.slice(0, 2).map((b) => `${b.name}, ${classLabel(cls(b.sectionId))}, at ${pct(b.percent)}`).join('; ')}${below.length > 2 ? `; and ${below.length - 2} more` : ''}` : ''}</p></div>`);
  const studentsBlock = studentStats.length && d.classes.length ? block({ title: 'Your students', id: 'std-h', link: { href: '#/classes', label: 'My classes' } },
    html`<div class="t-stats">${studentStats}</div>`,
    unscored.length ? say(unscored.map((s) => `${plural(s.students - s.scored, 'student')} in ${classLabel(cls(s.sectionId))} ${s.students - s.scored === 1 ? 'has' : 'have'} no score yet.`).join(' ')) : '') : '';

  // ----- Closing in your classes -----
  const horizon = shift(T, 14);
  const closing = (d.activities || []).filter((a) => !a.inClass && a.open && a.dueAt && a.dueAt >= now && a.dueAt.slice(0, 10) <= horizon);
  const byDate = groupBy(closing, (a) => a.dueAt.slice(0, 10));
  const verb = (a) => (a.kind === 'quiz' ? 'closes' : 'is due');
  const closeRows = Object.entries(byDate).map(([date, list]) => {
    if (list.length === 1) {
      const a = list[0];
      return { date, title: `${a.title} ${verb(a)}`, detail: `${classLabel(cls(a.sectionId))} · ${a.handedIn} of ${a.students} ${a.kind === 'quiz' ? 'have taken it' : 'have handed it in'}` };
    }
    const sections = [...new Set(list.map((a) => a.sectionId))];
    return sections.length === 1
      ? { date, title: `${list.length} close in ${classLabel(cls(sections[0]))}`, detail: listWords(list.map((a) => a.title)) }
      : { date, title: `${list.length} activities due`, detail: list.map((a) => `${a.title} (${classLabel(cls(a.sectionId))})`).join(', ') };
  });
  for (const r of noClassRuns(d.events || [], T, horizon)) closeRows.push(noClassRow(r));
  for (const a of (d.activities || []).filter((x) => !x.open && x.opensAt && x.opensAt >= now && x.opensAt.slice(0, 10) <= horizon)) closeRows.push({ date: a.opensAt.slice(0, 10), title: `${a.title} opens`, detail: `${classLabel(cls(a.sectionId))} · ${a.dueAt ? timeRange(a.opensAt.slice(11, 16), a.dueAt.slice(11, 16)) : time(a.opensAt.slice(11, 16))}` });
  const closeList = closeRows.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4).map((x) => ({ ...x, sub: shortDay(x.date) }));
  const closingBlock = closeList.length ? block({ title: 'Closing in your classes', total: monthTotal(closeList), id: 'due-h', link: has('calendar') ? { href: '#/calendar', label: 'Calendar' } : null }, dates(closeList)) : '';

  // ----- Handed in so far -----
  const handedBars = (d.activities || []).length ? block({ title: 'Handed in so far', total: `by activity${d.standing ? ` · passing is ${d.passingGrade}%` : ''}`, id: 'in-h', span: 't-s8', link: { href: '#/classes', label: 'My classes' } },
    // One bar list for every class, a caption per class, so the bars line up; the first three activities of each
    // class by date, and "All N" beside the caption opens the class's list (a phone page stays short).
    bars(d.classes.filter((c) => d.activities.some((a) => a.sectionId === c.id)).flatMap((c) => {
      const st = (d.standing || []).find((s) => s.sectionId === c.id);
      const list = d.activities.filter((a) => a.sectionId === c.id && (a.open || a.handedIn || (a.dueAt && a.dueAt < now)));
      if (!list.length) return [];
      const bar = (a) => {
        const closedNow = a.dueAt && a.dueAt < now;
        const missing = a.students - a.handedIn;
        // Past dates in full ("was due 16 December"); a date to come by its day within the week ("due Monday").
        const note = a.inClass ? `in class, ${dayMonth(a.dueAt)}` : closedNow ? `${a.open ? 'was due' : 'closed'} ${dayMonth(a.dueAt)}` : a.dueAt ? `${a.kind === 'quiz' ? 'closes' : 'due'} ${dueDay(T, a.dueAt)}` : 'no due date';
        // a share of the class: the bar is handed in out of the class's students
        return { label: a.title, detail: html`· ${note}${closedNow && missing > 0 && !a.inClass ? html`, <span class="t-flag">${missing} did not hand in</span>` : ''}`, value: a.students ? (a.handedIn / a.students) * 100 : 0, shown: `${a.handedIn} of ${a.students}` };
      };
      return [
        // "All N" set apart at the right, in the block head's link style, with a 44 px target on a phone.
        { caption: html`<span style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:2px 12px"><span>${classLabel(c)} · ${plural(c.taken, 'student')}${st?.average != null ? ` · class average ${pct(st.average)} across the ${plural(st.scored, 'student')} with a score` : ''}</span>${list.length > 3 ? html`<a class="t-more" href="#/classes/${c.id}/activities" aria-label="All ${list.length} activities in ${classLabel(c)}" style="text-decoration:none;padding-block:14px;margin-block:-14px">All ${list.length}</a>` : ''}</span>` },
        ...list.slice(0, 3).map(bar),
      ];
    }), { max: 100 })) : '';

  // ----- Side sheets -----
  const gradePanels = grading.map((g) => {
    const c = cls(g.id);
    const st = (d.standing || []).find((s) => s.sectionId === g.id);
    const inClass = (d.activities || []).filter((a) => a.sectionId === g.id && a.inClass && a.dueAt && a.dueAt <= now && a.scored < a.students);
    const href = (a) => (a.kind === 'quiz' ? `#/quizzes/${a.id}/results` : `#/assignments/${a.id}`);
    return panel({
      id: gradeId(g), fig: g.waiting, title: `Submissions to grade, ${classLabel(c)}`,
      why: g.oldest ? `${g.oldest.title} has waited ${ageWords(g.age)}, since ${dayMonth(g.oldest.since)}.` : '', whyLate: g.age >= 14,
      context: [c.course.title, plural(st?.students ?? c.taken, 'student'), [meets(c), c.room].filter(Boolean).join(', ')].filter(Boolean).join(' · '),
      body: html`<h3>By activity, longest waiting first</h3>
        ${rows(g.list.map((a) => {
          const act = (d.activities || []).find((x) => x.id === a.id);
          const closedNow = a.dueAt && a.dueAt < now;
          return { title: a.title, href: href(a), n: `${a.waiting} to grade`, detail: html`${[a.typeName, plural(a.points, 'point')].filter(Boolean).join(', ')} · ${closedNow ? html`<span class="t-flag">closed ${dayMonth(a.dueAt)}</span>` : `${a.kind === 'quiz' ? 'closes' : 'due'} ${dueDay(T, a.dueAt || T)}`}${act?.scored ? ` · ${act.scored} already scored` : ''}` };
        }))}
        ${inClass.length ? html`<h3>Also waiting in this class</h3>${inClass.map((a) => html`<p class="t-say">${plural(a.students - a.scored, 'score')} to enter for ${a.title}, done in class on ${dayMonth(a.dueAt)}. <a class="t-link" href="${activityHref(a)}">Enter them</a></p>`)}` : ''}`,
      foot: html`${btn('Start grading', { href: href(g.list[0]) })}${btn('Close', { second: true, attrs: 'data-close' })}`,
    });
  });
  const rollPanels = untaken.map((r) => {
    const c = cls(r.sectionId);
    return panel({
      id: rollId(r), fig: r.students, title: `Attendance, ${classLabel(c)}`,
      context: [c.course.title, `${longDate(T)}, ${timeRange(r.start, r.end)}`, c.room].filter(Boolean).join(' · '),
      body: html`<p class="t-say">Loading the class list…</p>`,
      foot: html`${btn('Save attendance', { attrs: `data-save-roll="${r.sectionId}"` })}${btn('Not now', { second: true, attrs: 'data-close' })}`,
    });
  });

  // The roll: loaded when its side sheet opens; saved with the class's own attendance (the same check as the
  // class's Attendance page: only the class's teacher, not for a future date).
  const rolls = {};
  const load = Object.fromEntries(untaken.map((r) => [rollId(r), async (bodyEl) => {
    const a = await api.get(`/api/classes/${r.sectionId}/attendance`);
    const todays = a.days.find((x) => x.date === T)?.records || {};
    rolls[r.sectionId] = { students: a.students, before: a.days.some((x) => x.date === T) ? todays : null };
    const month = (id, v) => a.days.filter((x) => x.records[id] === v).length;
    const hint = (s) => {
      const late = month(s.id, 'late');
      const absent = month(s.id, 'absent');
      if (!a.days.length) return 'no meeting taken this month';
      if (!late && !absent) return 'present at every meeting';
      return [late ? `late ${times(late)}` : '', absent ? `absent ${times(absent)}` : ''].filter(Boolean).join(', ') + ' this month';
    };
    const choices = (s) => ['present', 'late', 'absent', ...(todays[s.id] === 'excused' ? ['excused'] : [])];
    const absences = a.days.reduce((n, x) => n + Object.values(x.records).filter((v) => v === 'absent').length, 0);
    const lates = a.days.reduce((n, x) => n + Object.values(x.records).filter((v) => v === 'late').length, 0);
    const last = a.days.filter((x) => x.date !== T).at(-1);
    mount(bodyEl, html`
      <h3>Mark each student</h3>
      ${a.students.length ? html`<ul class="t-roll">${a.students.map((s, i) => html`<li><span><strong>${s.name}</strong><small>${[s.studentNo, hint(s)].filter(Boolean).join(' · ')}</small></span>
        <span class="t-seg" role="radiogroup" aria-label="${s.name}">${choices(s).map((v) => html`<label><input type="radio" name="roll-${i}" value="${v}" data-student="${s.id}" ${(todays[s.id] || 'present') === v ? 'checked' : ''}><span>${v[0].toUpperCase()}${v.slice(1)}</span></label>`)}</span></li>`)}</ul>`
        : html`<p class="t-say">Nobody is enrolled in this class yet.</p>`}
      <p class="t-say">Everyone starts as present: change only who is late or absent. You can correct it later from the class's <a class="t-link" href="#/classes/${r.sectionId}/attendance">Attendance page</a>.</p>
      <h3>This month</h3>
      <p class="t-say">${a.days.length ? `${plural(a.days.length, 'meeting')} taken${last ? `, the last on ${longDate(last.date)}` : ''}. ${absences ? `${plural(absences, 'absence')}` : 'No absences'} in this class; ${lates ? plural(lates, 'late mark') : 'nobody late'}.` : 'No meeting is taken yet this month.'}</p>
      <p class="t-say late" data-roll-error hidden></p>`);
  }]));

  function wire(root, { refresh, setFlash, closeThen }) {
    const onClick = async (e) => {
      const save = e.target.closest('[data-save-roll]');
      if (save) {
        const id = save.dataset.saveRoll;
        const p = save.closest('.t-panel');
        const records = Object.fromEntries([...p.querySelectorAll('input[type=radio]:checked')].map((x) => [x.dataset.student, x.value]));
        if (!rolls[id]) return;
        save.disabled = true;
        try {
          await api.put(`/api/classes/${id}/attendance/${T}`, { records });
          const counts = groupBy(Object.values(records), (v) => v);
          const c = cls(id);
          // "<Verb> <item> · <effect>." as after every action on a dashboard.
          setFlash({ text: `Saved attendance for ${classLabel(c)} · ${['present', 'late', 'absent', 'excused'].filter((k) => counts[k]).map((k) => `${counts[k].length} ${k}`).join(', ')}.`, sectionId: id, before: rolls[id].before });
          // The side sheet closes first (its step in the history goes), then the page is drawn again with the
          // saved line, which takes the focus.
          closeThen(async () => {
            await refresh();
            focusResult(root);
          });
        } catch (err) {
          save.disabled = false;
          const box = p.querySelector('[data-roll-error]');
          if (box) {
            box.hidden = false;
            box.textContent = err.message || 'The roll could not be saved.';
          }
        }
        return;
      }
      if (e.target.closest('[data-undo]') && flash) {
        // Undo puts back what was there before (nothing: the day is removed again).
        await api.put(`/api/classes/${flash.sectionId}/attendance/${T}`, { records: flash.before || {} });
        setFlash(null);
        await refresh();
        focusResult(root);
      }
    };
    root.addEventListener('click', onClick);
    return () => root.removeEventListener('click', onClick);
  }

  const page = dash(
    head(top),
    grid(col(body, handedBars), rail(todayBlock, studentsBlock, closingBlock)),
    gradePanels, rollPanels);
  return { page, load, wire };
}

// ---------- small helpers ----------
function groupBy(list, key) {
  const out = {};
  for (const x of list) (out[key(x)] ||= []).push(x);
  return out;
}
// An ISO time as the local date ('YYYY-MM-DD').
export function localDay(iso) {
  const t = new Date(iso);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}
export { shift as addDaysTo, groupBy };

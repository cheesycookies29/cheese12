// The Admin panel's home, a day sheet: what waits for the office (enrollment requests, applicants, full sections with
// a waitlist, students in no section) on one sheet; seats, the term's dates and the latest activity on the desk; the
// fullest and emptiest sections below. The waitlist line opens a side sheet on its section. Data: /api/admin/dashboard.
import { api } from '../../api.js';
import { html, mount, toast } from '../../ui.js';
import { ctx } from '../../shell.js';
import { userCan, ROLES } from '/shared/roles.js';
import {
  dash, head, grid, col, rail, sheet, group, line, empty, clear, block, stats, say, meter, rows, dates, bars, panel, btn,
  wireLayers, layerHref, ageWords, dueWords, plural, daysBetween,
  redraw, loadingSheet, failedSheet,
} from '../../dash.js';
import { lookups } from '../common.js';
import { sectionDialog } from './sections.js';
import { userDialog } from './people.js';

const can = (p) => userCan(ctx.user, p);
const ymdOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const localYmd = (iso) => ymdOf(new Date(iso)); // a timestamp's day where the school is
const dayMonth = (ymd) => new Date(`${ymd}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
const weekday = (ymd) => new Date(`${ymd}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'long' });
const list = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
const n = (x) => Number(x).toLocaleString('en-PH');

// "Good morning, Ada" and "Administrator · Main Campus · 1st Semester, AY 2026–2027 · as of 8:40 AM, Thursday 17 December"
export function greeting(user, now = new Date()) {
  const h = now.getHours();
  return `Good ${h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}, ${String(user?.name || '').split(/\s+/)[0]}`;
}
export const asOf = (now = new Date()) => `as of ${now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}, ${now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}`;

// The latest enrollment activity in a few rows: one student's changes of a day in one row, and the same change of
// one section by several students in one row ("Mae Javier and Kyle Bautista · Joined the waitlist for IT210 A").
const VERB = { pending: 'Asked for', enrolled: 'Enrolled in', waitlisted: 'Joined the waitlist for', dropped: 'Dropped', completed: 'Completed' };
export function activityRows(recent) {
  const byStudent = new Map();
  for (const e of recent) {
    if (!e.student || !e.section) continue;
    const k = `${e.student.id}|${localYmd(e.updatedAt)}`;
    if (!byStudent.has(k)) byStudent.set(k, { names: [e.student.name], day: localYmd(e.updatedAt), at: e.updatedAt, parts: new Map(), status: e.status, note: '' });
    const g = byStudent.get(k);
    const label = `${e.section.course.code} ${e.section.name}`;
    if (!g.parts.has(e.status)) g.parts.set(e.status, []);
    if (!g.parts.get(e.status).includes(label)) g.parts.get(e.status).push(label);
    if (e.status === 'rejected') g.note = e.history?.at(-1)?.note || '';
  }
  const merged = [];
  for (const g of byStudent.values()) {
    const what = [...g.parts].map(([st, labels], i) => (st === 'rejected' ? `${list(labels)} rejected` : `${i ? (VERB[st] || st).toLowerCase() : VERB[st] || st} ${list(labels)}`)).join('; ');
    const same = merged.find((m) => m.what === what && m.day === g.day);
    if (same) same.names.push(...g.names);
    else merged.push({ ...g, what });
  }
  return merged.slice(0, 3).map((m) => ({
    title: m.names.length > 3 ? `${m.names.slice(0, 2).join(', ')} and ${m.names.length - 2} more` : list(m.names),
    detail: `${m.what}${m.note ? `: ${m.note.replace(/\.$/, '')}` : ''} · ${dayMonth(m.day)}`,
    href: `#/enrollment?status=${m.status}`,
  }));
}

// The waitlist side sheet's id for a section ("waitlist-it210-a"), so the layer can be linked.
const waitId = (w) => `waitlist-${`${w.code}-${w.name}`.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

export async function dashboardView(el, _params, query = {}) {
  const now = new Date();
  const role = ROLES[ctx.user.role]?.label || '';
  // While the page reads (after a moment, so a quick read does not flicker), and when it cannot be read: the head
  // stays and the sheet says so.
  const title = greeting(ctx.user, now);
  const slow = setTimeout(() => !el.childElementCount && mount(el, loadingSheet(title, { context: [role, asOf(now)].filter(Boolean).join(' · ') })), 150);
  let d;
  try {
    d = await api.get('/api/admin/dashboard');
  } catch (err) {
    if (err?.status === 401) throw err; // signed out: the app frame asks to sign in again
    mount(el, failedSheet(title, err?.status ? err.message : 'ATLAS could not reach the server', { context: [role, asOf(now)].filter(Boolean).join(' · ') }));
    return () => {};
  } finally {
    clearTimeout(slow);
  }
  const t = d.term;
  const today = d.today;
  const began = t && t.startDate <= today;
  const pending = can('enrollment.manage') && d.pending > 0 ? d : null;
  const waitlists = can('enrollment.manage') ? d.waitlists || [] : [];

  // ---------- the sheet: late (waiting since before classes began, while they run), then waiting ----------
  // Nothing in the app sets a time limit for these queues; what makes them late is that classes have begun while
  // the student still has no confirmed seat.
  const lateFrom = (iso) => Boolean(began && iso && localYmd(iso) < t.startDate);
  const pendingLate = lateFrom(d.pendingOldestAt);
  const pendingLine = pending && line({
    fig: n(d.pending),
    title: `Enrollment request${d.pending === 1 ? '' : 's'} to review`,
    detail: `From ${plural(d.pendingStudents, 'student')}${d.pendingTop?.length ? `, most for ${list(d.pendingTop.map((c) => `${c.code} (${c.n})`))}` : ''} · approving confirms the seat`,
    when: ageWords(daysBetween(localYmd(d.pendingOldestAt), today)),
    whenNote: 'the oldest',
    tone: pendingLate ? 'late' : '',
    href: '#/enrollment?status=pending',
  });
  const waitLines = waitlists.slice(0, 2).map((w) => line({
    fig: n(w.waitlisted),
    title: `${w.waitlisted === 1 ? 'Student' : 'Students'} on the waitlist for ${w.code}\u00a0${w.name}`,
    detail: `${w.title}${w.teacher ? `, ${w.teacher}` : ''} · ${w.taken >= w.capacity ? `full at ${w.taken} of ${w.capacity} seats` : `${w.taken} of ${w.capacity} seats taken`}${w.otherSections ? `; ${w.code} has ${plural(w.otherSections, 'other section')}` : `, and the only section of ${w.code}`}`,
    when: ageWords(daysBetween(localYmd(w.since), today)),
    whenNote: `since ${dayMonth(localYmd(w.since))}`,
    tone: lateFrom(w.since) ? 'late' : '',
    opens: waitId(w),
  }));
  const late = [pendingLate && pendingLine, ...waitLines.filter((_, i) => lateFrom(waitlists[i].since))].filter(Boolean);
  const waiting = [
    !pendingLate && pendingLine,
    ...waitLines.filter((_, i) => !lateFrom(waitlists[i].since)),
    can('students.manage') && d.applicants > 0 && line({
      fig: n(d.applicants),
      title: `Applicant${d.applicants === 1 ? '' : 's'} to admit`,
      detail: d.applicantsOldest ? `${d.applicants === 1 ? '' : 'The oldest, '}${d.applicantsOldest.name}${d.applicantsOldest.program ? ` for ${d.applicantsOldest.program}` : ''}, applied on ${dayMonth(localYmd(d.applicantsOldest.appliedAt))} · admitting opens the account and tells them` : '',
      when: d.applicantsOldest ? ageWords(daysBetween(localYmd(d.applicantsOldest.appliedAt), today)) : '',
      whenNote: d.applicants > 1 && d.applicantsOldest ? 'the oldest' : '',
      href: '#/applicants',
    }),
    can('students.manage') && t && d.noSection > 0 && line({
      fig: n(d.noSection),
      title: `${d.noSection === 1 ? 'Student' : 'Students'} not in any section yet`,
      detail: `${list(d.noSectionNames.map((s) => s.name).concat(d.noSection > d.noSectionNames.length ? [`${d.noSection - d.noSectionNames.length} more`] : []))} · no class, request or waitlist place this term`,
      when: t.open ? `by ${dayMonth(t.enrollEnd)}` : '',
      whenNote: t.open ? 'enrollment closes' : '',
      href: d.noSection === 1 ? `#/people/${d.noSectionNames[0].id}` : '#/students',
      one: true,
    }),
    can('catalog.manage') && d.unassigned > 0 && line({
      fig: n(d.unassigned),
      title: `Section${d.unassigned === 1 ? '' : 's'} without a teacher`,
      detail: 'Assign one under Sections so the class can start',
      href: '#/sections',
      one: true,
    }),
  ].filter(Boolean);
  const items = (pending ? d.pending : 0) + waitlists.reduce((s, w) => s + w.waitlisted, 0) + (can('students.manage') ? d.applicants + (t ? d.noSection : 0) : 0) + (can('catalog.manage') ? d.unassigned : 0);
  const closes = t?.open ? daysBetween(today, t.enrollEnd) : null;

  // ---------- the term's dates, soonest first ----------
  const termDates = t ? [
    d.exam && { date: d.exam.startDate, end: d.exam.endDate, title: d.exam.title, detail: `${weekday(d.exam.startDate)}, ${dueWords(daysBetween(today, d.exam.startDate))}${d.exam.endDate !== d.exam.startDate ? ` · to ${dayMonth(d.exam.endDate)}` : ''}` },
    t.enrollEnd && { date: t.enrollEnd, title: 'Enrollment closes', detail: html`<span class="t-soon">${dueWords(daysBetween(today, t.enrollEnd))}</span>${t.enrollStart ? ` · open since ${dayMonth(t.enrollStart)}` : ''}` },
    t.dropDeadline && { date: t.dropDeadline, title: 'Last day to drop', detail: `${weekday(t.dropDeadline)}, ${dueWords(daysBetween(today, t.dropDeadline))}` },
    t.endDate && { date: t.endDate, title: 'Classes end', detail: t.startDate ? `Classes began on ${dayMonth(t.startDate)}` : '' },
  ].filter((x) => x && (x.end || x.date) >= today).sort((a, b) => a.date.localeCompare(b.date)) : [];

  // ---------- below: the fullest and emptiest sections ----------
  const short = [...new Set(d.fullest.filter((s) => s.capacity - s.taken <= 1).map((s) => s.code))];
  const fullIds = new Set(d.fullest.map((s) => s.id));
  const barRow = (s) => {
    const w = waitlists.find((x) => x.id === s.id);
    return {
      label: html`<strong>${s.code} ${s.name}</strong>`,
      detail: html`· ${[s.title, s.teacher].filter(Boolean).join(', ')}${w ? html` · <a class="t-link" href="${layerHref(waitId(w))}" data-opens="${waitId(w)}" aria-haspopup="dialog">${w.waitlisted} on the waitlist</a>` : ''}${!s.taken && s.prerequisites.length ? ` · needs ${list(s.prerequisites)} passed first` : ''}`,
      value: s.taken, shown: `${s.taken} of ${s.capacity}`, none: !s.taken,
      max: s.capacity,
    };
  };
  // Each bar is seats taken out of that section's seats (sections differ in size), so the width is the share.
  const sectionBars = (title, secs) => [{ caption: title }, ...secs.map(barRow).map((b) => ({ ...b, value: b.max ? (b.value / b.max) * 100 : 0 }))];
  const emptiest = d.emptiest.filter((s) => !fullIds.has(s.id));

  const sumWords = [items ? plural(items, 'item') : '', closes != null && closes >= 0 ? `enrollment closes ${dueWords(closes)}` : ''].filter(Boolean).join(' · ');
  const nextDate = termDates[0];

  mount(el, dash(
    head({
      title,
      context: [role, d.campus, t?.name, asOf(now)].filter(Boolean).join(' · '),
      actions: html`${can('students.manage') ? btn('Add a student', { second: true, attrs: 'data-add="student"' }) : ''}${can('catalog.manage') && t ? btn('Add a section', { second: true, attrs: 'data-add="section"' }) : ''}`,
    }),
    grid(
      col(
        sheet({ title: 'Waiting for you', sum: sumWords, span: '' },
          late.length ? group(`Late: classes began on ${dayMonth(t.startDate)}`, late, { late: true }) : '',
          group(late.length ? 'Waiting' : '', waiting),
          late.length || waiting.length
            ? (d.sections && !d.unassigned ? clear(html`<strong>Nothing else.</strong> Every one of the ${n(d.sections)} sections has a teacher.`) : '')
            : empty('Nothing waits for you.', !t
              ? html` To start, add a <a href="#/terms">term</a>, <a href="#/courses">courses</a> and <a href="#/sections">sections</a>, then <a href="#/students">students</a> and <a href="#/teachers">teachers</a>. To look around first, load <a href="#/data">demo data</a>.`
              : nextDate ? ` The next date is ${nextDate.title.charAt(0).toLowerCase()}${nextDate.title.slice(1)}, ${dayMonth(nextDate.date)}.` : ' Enrollment requests and applicants appear here as they come in.')),
        t && d.sections ? block({ title: 'Fullest and emptiest sections', total: `${n(d.sections)} this term`, link: { href: '#/sections', label: 'All sections' }, id: 'full-h' },
          say([
            short.length ? `Room is short only in ${list(short)}.` : 'Every section has at least two seats left.',
            d.sectionsLow ? `${plural(d.sectionsLow, 'section is', 'sections are')} under 30% full.` : '',
          ].filter(Boolean).join(' ').replace(/^(\d+) sections? (is|are)/, '$1 sections $2')),
          html`<div style="margin-top:14px">${bars([...sectionBars('Fullest', d.fullest), ...(emptiest.length ? sectionBars('Emptiest', emptiest) : [])], { max: 100 })}</div>`) : ''),
      rail(
        t ? block({ title: 'Seats this term', link: { href: '#/sections', label: 'All sections' }, id: 'seats-h' },
          stats([
            { value: n(d.enrolled), unit: `of ${n(d.capacity)}`, label: 'seats taken' },
            { value: n(d.sections), unit: d.sections === 1 ? 'section' : 'sections', label: [d.sectionsFull ? `${d.sectionsFull} full` : 'none full', d.sectionsOneLeft ? `${d.sectionsOneLeft} with one seat left` : ''].filter(Boolean).join(', ') },
          ]),
          html`<div style="margin-top:14px">${meter(d.enrolled, d.capacity, `${n(d.enrolled)} of ${n(d.capacity)} seats taken`)}</div>`,
          say(d.capacity ? `${Math.round((d.enrolled / d.capacity) * 100)}% taken.${d.pending ? ` It becomes ${Math.round(((d.enrolled + d.pending) / d.capacity) * 100)}% once the ${n(d.pending)} request${d.pending === 1 ? ' is' : 's are'} approved.` : ''}` : 'No seats are offered yet.')) : '',
        termDates.length ? block({ title: 'Term dates', link: can('catalog.manage') ? { href: '#/terms', label: 'Change the dates' } : { href: '#/calendar', label: 'Calendar' }, id: 'term-h' }, dates(termDates)) : '',
        d.recent.length ? block({ title: 'Latest enrollment activity', link: can('enrollment.manage') ? { href: '#/enrollment?status=', label: 'All' } : null, id: 'act-h' }, rows(activityRows(d.recent).map((r) => (can('enrollment.manage') ? r : { ...r, href: '' })))) : ''),
    ),
    waitlists.slice(0, 2).map((w) => panel({
      id: waitId(w),
      fig: n(w.waitlisted),
      title: `On the waitlist for ${w.code}\u00a0${w.name}`,
      why: `${w.waitlisted === 1 ? 'The student has' : 'They have'} waited since ${dayMonth(localYmd(w.since))}, ${ageWords(daysBetween(localYmd(w.since), today))}. ${w.taken >= w.capacity ? 'The section is full' : 'The section has seats held by requests'}${w.otherSections ? '.' : ` and ${w.code} has no other section.`}`,
      whyLate: lateFrom(w.since),
      context: '',
      foot: html`${can('catalog.manage') ? btn(`Add seats to ${w.code} ${w.name}`, { attrs: `data-seats="${w.id}"` }) : ''}${btn('Open the section', { href: `#/sections/${w.id}`, second: can('catalog.manage') })}`,
    })),
  ));

  // The side sheet on a full section: seats, the waitlist in order, and the ways out (GET /api/admin/sections/:id).
  const load = Object.fromEntries(waitlists.slice(0, 2).map((w) => [waitId(w), async (body, p) => {
    const s = await api.get(`/api/admin/sections/${w.id}`);
    const holding = s.roster.filter((e) => ['enrolled', 'pending'].includes(e.status));
    const queue = s.roster.filter((e) => e.status === 'waitlisted').sort((a, b) => a.position - b.position);
    const ctxLine = p.querySelector('.t-panel-head');
    ctxLine.insertAdjacentHTML('beforeend', String(html`<p>${[s.course.title, s.teacher?.name, [s.schedule, s.room].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</p>`));
    const free = Math.max(0, s.capacity - s.taken);
    mount(body, html`
      <h3>Seats</h3>
      <div class="t-row has-meter"><span><strong>${s.taken} of ${s.capacity} taken</strong>${holding.length ? html`<small>${list(holding.slice(0, 6).map((e) => e.student.name).concat(holding.length > 6 ? [`${holding.length - 6} more`] : []))}</small>` : ''}</span><span class="t-n">${free ? `${free} free` : 'none free'}</span></div>
      ${meter(s.taken, s.capacity, `${s.taken} of ${s.capacity} seats taken`)}
      <h3>Waitlist, in the order they move up</h3>
      ${queue.length ? rows(queue.map((e) => ({ title: `${e.position} · ${e.student.name}`, detail: [[e.student.program, e.student.yearLevel].filter(Boolean).join(' '), e.student.studentNo].filter(Boolean).join(' · '), href: can('students.manage') ? `#/people/${e.student.id}` : '' }))) : say('Nobody is on the waitlist now.')}
      <h3>What you can do</h3>
      ${say(html`<strong>Add seats to ${s.course.code} ${s.name}.</strong> The waitlist moves up by itself, in this order, as soon as the seats are there.${s.room ? ` Check that ${s.room} holds ${s.capacity + queue.length}.` : ''}`)}
      ${say(html`<strong>Or open another section of ${s.course.code}.</strong> It needs a teacher, a room and a time; the waitlist does not move to it by itself.${w.teacherLoad && s.teacher ? ` ${s.teacher.name} teaches ${plural(w.teacherLoad.sections, 'section')}, ${plural(w.teacherLoad.units, 'unit')}, this term.` : ''}`)}`);
  }]));
  const layers = wireLayers(el, { query, load });

  // Head actions and the side sheet's "Add seats": the Admin panel's own dialogs (same endpoints and permission checks).
  const reload = () => redraw(); // the router draws the page again
  el.onclick = async (e) => { // assigned, not added: one handler however often the page is drawn
    const add = e.target.closest('[data-add]');
    const seats = e.target.closest('[data-seats]');
    if (!add && !seats) return;
    try {
      if (add?.dataset.add === 'student') {
        const { programs } = await lookups('programs');
        userDialog({ role: 'student', programs }, (u) => (location.hash = `#/people/${u.id}`));
      } else if (add?.dataset.add === 'section') {
        const { terms, courses, teachers } = await lookups('terms', 'courses', 'teachers');
        sectionDialog({ terms, courses, teachers, termId: t.id }, (s) => (location.hash = `#/sections/${s.id}`));
      } else if (seats) {
        layers.close();
        const [s, { terms, courses, teachers }] = await Promise.all([api.get(`/api/admin/sections/${seats.dataset.seats}`), lookups('terms', 'courses', 'teachers')]);
        // The same Edit dialog as Sections, titled for the one change and opened on Capacity.
        sectionDialog({ section: s, terms, courses, teachers, title: `Add seats to ${s.course.code} ${s.name}`, focus: 'capacity' }, reload);
      }
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  return () => layers();
}

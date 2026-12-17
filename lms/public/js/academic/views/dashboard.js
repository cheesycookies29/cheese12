// Academic's home, a day sheet for the registrar and for the dean (chosen by permission: academic.records gives the
// registrar's office layout, grades.approve without it the dean's). One sheet holds what waits for the person, its
// age in words; what waits on someone else sits under a rule. The desk holds registration or students in trouble,
// the faculty's load and the dates coming up; below, the term's grade sheets. Side sheets: document requests
// (registrar), a grade sheet and a grade change to decide (dean). Data: /api/academic/dashboard.
import { api } from '../../api.js';
import { ctx } from '../../shell.js';
import { html, mount, toast, confirmDialog, modal, money } from '../../ui.js';
import { ROLES } from '/shared/roles.js';
import { fmtGrade } from '/shared/academic.js';
import {
  dash, head, grid, col, rail, sheet, group, line, empty, passedOn, undoLine, block, val, say, stats, rows, dates, weight, key, bars,
  meter, panel, btn, kv, wireLayers, ageWords, dueWords, dueTone, plural, daysBetween,
  redraw, loadingSheet, failedSheet,
} from '../../dash.js';
import { ac, can } from '../state.js';
import { sheetFindings, averageWords, doneWords } from './dashboard-sheet.js';

const ymdOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const localYmd = (iso) => ymdOf(new Date(iso)); // a timestamp's day where the school is
const dayMonth = (ymd) => new Date(`${ymd}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
const weekday = (ymd) => new Date(`${ymd}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'long' });
const list = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
const n = (x) => Number(x).toLocaleString('en-PH');
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const word = (x) => WORDS[x] ?? n(x); // "two are failing", "six sections"
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const slug = (...parts) => parts.join('-').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export const greeting = (user, now = new Date()) => `Good ${now.getHours() < 12 ? 'morning' : now.getHours() < 18 ? 'afternoon' : 'evening'}, ${String(user?.name || '').split(/\s+/)[0]}`;
const asOf = (now) => `as of ${now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}, ${now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}`;

// A grade in words: "INC", "2.25", "Dropped".
const gradeWord = (g) => (g.remark === 'inc' ? 'INC' : g.remark === 'dropped' ? 'Dropped' : fmtGrade(g.grade));
// A date's distance in words on the Coming up list, gold within SOON_DAYS (dash.js dueTone), as on every dashboard.
const inDaysWords = (days) => (dueTone(days) ? html`<span class="t-soon">${dueWords(days)}</span>` : dueWords(days));
// What the last decision from a side sheet did, said at the top of the sheet once the page is drawn again (and
// focused there, dash.js focusResult): "Approved the grade sheet of GE101 A · 63 students. The registrar can now post
// it." (dashboard-sheet.js doneWords).
let lastDone = '';
// A decision refused because the grade sheet or the change is no longer what the side sheet showed (409: the
// decision sends what was shown, `expect`, and the endpoint checks it): { layer, text }. The page is drawn again and
// the side sheet opens again on what is there now, the sentence at its head.
let lastStale = null;

export async function dashboardView(el, _params, query = {}) {
  const now = new Date();
  const me = ctx.user;
  const role = me.title || ROLES[me.role]?.label || '';
  // While the page reads (after a moment, so a quick read does not flicker), and when it cannot be read: the head
  // stays and the sheet says so.
  const title = greeting(me, now);
  // The line under the greeting, the same while the page reads, when it cannot be read and once it is read: only what
  // the browser already knows (role, campus, term, time); what only the server knows goes in the sheet.
  const context0 = [role, ctx.info?.campusName, ctx.info?.branding?.termName, asOf(now)].filter(Boolean).join(' · ');
  // Drawn again after an action: the sheet is there at once, so the router's own step (the side sheet's Back) finds
  // the page and does not draw it a second time, which would lose the result line.
  if (lastDone || lastStale) mount(el, loadingSheet(title, { context: context0 }));
  const slow = setTimeout(() => !el.childElementCount && mount(el, loadingSheet(title, { context: context0 })), 150);
  let d;
  try {
    d = await api.get('/api/academic/dashboard');
  } catch (err) {
    if (err?.status === 401) throw err; // signed out: the app frame asks to sign in again
    mount(el, failedSheet(title, err?.status ? '' : 'ATLAS could not reach the server', { context: context0 }));
    return () => {};
  } finally {
    clearTimeout(slow);
  }
  const today = d.today;
  const t = d.term;
  const records = can('academic.records'); // the registrar's office
  const decides = can('grades.approve'); // the dean
  const curricula = can('academic.curricula');
  const officeLayout = records || !decides;
  const ageOf = (iso) => ageWords(daysBetween(localYmd(iso), today));
  const since = (iso) => `since ${dayMonth(localYmd(iso))}`;
  // A side sheet's reason, age first: "has waited 4 days, since 13 December" or "came in today".
  const waited = (iso) => (ageOf(iso) === 'today' ? 'came in today' : `has waited ${ageOf(iso)}, ${since(iso)}`);
  const deciderOf = (b) => me.role !== 'admin' && (decides || records) && !b.preparedByIds.includes(me.id);

  // ---------- what waits for this person ----------
  // Grade sheets to approve: the figure is the students whose grades wait (the dean's decision holds them all).
  const sheetsToApprove = decides ? d.submittedSheets.slice(0, 3).map((s) => ({
    late: s.termEnded,
    html: line({
      fig: n(s.students), title: `Students' grades to approve: ${s.code}\u00a0${s.section}`, where: 'Grade sheet',
      detail: `${[s.title, s.teacher].filter(Boolean).join(', ')} · ${s.termName}`,
      when: ageOf(s.submittedAt), whenNote: since(s.submittedAt), tone: s.termEnded ? 'late' : '', opens: slug('sheet', s.code, s.section),
    }),
  })) : [];
  const moreSheets = decides && d.submittedSheets.length > 3 ? line({ fig: n(d.submittedSheets.length - 3), title: `More grade sheet${d.submittedSheets.length - 3 === 1 ? '' : 's'} to approve`, detail: 'All of them under Grade sheets, oldest first', href: '#/grade-sheets?status=submitted', one: true }) : '';
  const approved = d.approvedSheets;
  const toPost = records && approved.length ? {
    late: approved.some((s) => s.termEnded),
    html: line({
      fig: n(approved.length), title: `Approved grade sheet${approved.length === 1 ? '' : 's'} to post`, where: approved.length === 1 ? '' : 'Grade sheets',
      detail: approved.length === 1 ? `${approved[0].code} ${approved[0].section}, ${approved[0].title} · ${[plural(approved[0].students, 'student'), approved[0].approvedBy && `approved by ${approved[0].approvedBy}`].filter(Boolean).join(', ')}` : `${list(approved.slice(0, 3).map((s) => `${s.code} ${s.section}`))}${approved.length > 3 ? ' and more' : ''} · posting puts the grades on each student's record`,
      when: ageOf(approved[0].approvedAt), whenNote: since(approved[0].approvedAt),
      tone: approved.some((s) => s.termEnded) ? 'late' : '', href: approved.length === 1 ? `#/grade-sheets/${approved[0].sectionId}` : '#/grade-sheets?status=approved',
    }),
  } : null;
  const myChange = (c) => c.requestedById === me.id;
  const changesToDecide = decides ? d.changes.filter((c) => !myChange(c)).slice(0, 3).map((c) => line({
    fig: '1', title: `${c.kind === 'inc' ? 'INC completion' : 'Grade change'}: ${c.courseCode}, ${c.student.name}`,
    detail: `From ${gradeWord(c.from)} to ${gradeWord(c.to)}${c.to.remark === 'passed' ? ', passed' : c.to.remark === 'failed' ? ', failed' : ''} · asked by ${c.requestedBy}`,
    when: ageOf(c.createdAt), whenNote: since(c.createdAt), opens: slug('change', c.id.slice(0, 8)),
  })) : [];
  const batchesToCheck = d.oldRecords.filter(deciderOf).slice(0, 2).map((b) => line({
    fig: n(b.rows), title: `Old-records batch ${b.no} to check`, where: 'Old records',
    detail: `${plural(b.rows, 'row')} for ${plural(b.students, 'student')}${b.note ? ` · ${b.note.charAt(0).toLowerCase()}${b.note.slice(1)}` : ''}`,
    when: ageOf(b.createdAt), whenNote: since(b.createdAt), href: `#/old-records/${b.id}`,
  }));
  // A curriculum still in draft is the dean's to finish: on the dean's sheet it is theirs; on the registrar's office
  // sheet it waits with others (under the rule, grey), and its students are not counted as the office's work.
  const draftsWithOthers = records && !decides;
  const draftLines = curricula ? d.drafts.slice(0, 2).map((c) => line({
    quiet: draftsWithOthers, one: draftsWithOthers,
    fig: n(c.students), title: `${c.program} students wait for the ${c.code} ${c.series} curriculum`,
    detail: `Still a draft${c.filled.length ? `, with subjects only for ${list(c.filled)}` : ', with no subjects yet'}`,
    when: 'draft', whenNote: draftsWithOthers ? 'the dean finishes it' : '', href: `#/curricula/${c.id}`,
  })) : [];
  const r = d.requests;
  const requestLine = records && r.office ? line({
    fig: n(r.office), title: `Document request${r.office === 1 ? '' : 's'} to work on`,
    detail: `${[r.ready && `${r.ready} to release`, r.processing && `${r.processing} being prepared`, r.paid && `${r.paid} just paid`].filter(Boolean).join(', ')}${d.requestsUnpaid ? ` · ${d.requestsUnpaid} more wait for the student to pay` : ''}`,
    when: ageOf(r.oldestAt), whenNote: since(r.oldestAt), opens: 'requests',
  }) : '';
  const fees = d.fees || {};
  const enrollOpen = t && t.enrollEnd >= today && t.enrollStart <= today;
  const officeLines = records ? [
    requestLine,
    fees.enlisted && line({ fig: n(fees.enlisted), title: `Enlisted student${fees.enlisted === 1 ? '' : 's'} to assess`, detail: 'Assess each one, then give the order of payment', when: enrollOpen ? dueWords(daysBetween(today, t.enrollEnd)) : '', whenNote: enrollOpen ? `enrollment closes ${dayMonth(t.enrollEnd)}` : '', tone: enrollOpen ? dueTone(daysBetween(today, t.enrollEnd)) : '', href: '#/assessments?status=enlisted' }),
    fees.stale && line({ fig: n(fees.stale), title: `Assessment${fees.stale === 1 ? '' : 's'} out of date`, detail: 'Subjects, free higher education or scholarships changed since: assess again', href: '#/assessments?status=stale' }),
    fees.review && line({ fig: n(fees.review), title: `Student${fees.review === 1 ? '' : 's'} to review for free higher education`, detail: 'ATLAS cannot decide from the record: decide, with the reason', href: '#/assessments?status=fhe-review' }),
    d.noCurriculumReady && line({ fig: n(d.noCurriculumReady), title: `Student${d.noCurriculumReady === 1 ? '' : 's'} to give a curriculum`, detail: 'Their programs\' curricula are posted: assign each one', href: '#/students?filter=no-curriculum', one: true }),
    d.requirementsMissing && line({ fig: n(d.requirementsMissing), title: `Student${d.requirementsMissing === 1 ? '' : 's'} missing requirements`, detail: 'PSA, Form 138, good moral and the rest, by student type', href: '#/students?filter=requirements', one: true }),
    me.role !== 'admin' && d.graduationsPending && line({ fig: n(d.graduationsPending), title: `Graduation record${d.graduationsPending === 1 ? '' : 's'} to confirm`, detail: 'A second person confirms each one', href: '#/reports', one: true }),
  ].filter(Boolean) : [];

  // ---------- what waits on someone else (the registrar's sheet, under the rule) ----------
  const withDean = !decides ? d.submittedSheets.slice(0, 2).map((s) => line({
    quiet: true, fig: n(1), title: `${s.code}\u00a0${s.section} grade sheet, waiting for the dean's approval`,
    detail: `${[s.teacher, plural(s.students, 'student')].filter(Boolean).join(', ')} · ${s.termEnded ? `${s.termName}, which has ended` : 'you post it once approved'}`,
    when: ageOf(s.submittedAt), whenNote: since(s.submittedAt), tone: s.termEnded ? 'late' : '', href: `#/grade-sheets/${s.sectionId}`,
  })) : [];
  const sentChanges = d.changes.filter(myChange);
  const sentBatches = d.oldRecords.filter((b) => b.preparedByIds.includes(me.id));
  const sent = [...sentChanges.map((c) => ({ text: `${c.kind === 'inc' ? 'INC completion' : 'grade change'}, ${c.courseCode}, ${c.student.name}`, at: c.createdAt })), ...sentBatches.map((b) => ({ text: `old records ${b.no}`, at: b.createdAt }))];
  const sentLine = sent.length ? line({
    quiet: true, fig: n(sent.length), title: `Record${sent.length === 1 ? '' : 's'} you sent for approval`,
    detail: `${cap(sent.map((x) => x.text).join(' · '))}${sent.length === 1 ? ' · a second person decides' : ''}`, when: ageOf(sent.map((x) => x.at).sort()[0]), whenNote: since(sent.map((x) => x.at).sort()[0]),
    href: sentChanges.length ? '#/changes' : '#/old-records',
  }) : '';
  const others = [...(draftsWithOthers ? draftLines : []), ...withDean, sentLine].filter(Boolean);
  const draftStudents = d.drafts.slice(0, draftLines.length).reduce((s, c) => s + c.students, 0);

  // ---------- the sheet ----------
  let sheetContent;
  let sum;
  if (officeLayout) {
    const late = [toPost?.late && toPost.html, ...sheetsToApprove.filter((x) => x.late).map((x) => x.html)].filter(Boolean);
    const waiting = [toPost && !toPost.late && toPost.html, ...sheetsToApprove.filter((x) => !x.late).map((x) => x.html), moreSheets, ...changesToDecide, ...batchesToCheck, ...officeLines, ...(draftsWithOthers ? [] : draftLines)].filter(Boolean);
    const mine = (toPost ? approved.length : 0) + sheetsToApprove.length + changesToDecide.length + batchesToCheck.length + (records ? r.office + (fees.enlisted || 0) + (fees.stale || 0) + (fees.review || 0) + d.noCurriculumReady + d.requirementsMissing : 0) + (draftsWithOthers ? 0 : draftStudents);
    const theirs = withDean.length + sent.length + (draftsWithOthers ? draftStudents : 0);
    sum = [mine ? `${n(mine)} for the office` : '', theirs ? `${n(theirs)} more with others` : ''].filter(Boolean).join(' · ');
    sheetContent = [
      lastDone ? undoLine(lastDone) : '',
      group('Late: from a term that has ended', late, { late: true }),
      group(late.length ? 'Waiting' : '', waiting),
      !late.length && !waiting.length ? empty('Nothing waits for you.', nextThing()) : '',
      passedOn(html`<strong>Nothing here is yours to do yet.</strong> With others, until they finish or decide:`, others),
    ];
  } else {
    const late = sheetsToApprove.filter((x) => x.late).map((x) => x.html);
    const decide = [...sheetsToApprove.filter((x) => !x.late).map((x) => x.html), moreSheets, ...changesToDecide, ...batchesToCheck].filter(Boolean);
    const decisions = sheetsToApprove.length + changesToDecide.length + batchesToCheck.length;
    const held = d.submittedSheets.slice(0, 3).reduce((s, x) => s + x.students, 0) + changesToDecide.length + d.oldRecords.filter(deciderOf).slice(0, 2).reduce((s, b) => s + b.students, 0) + draftStudents;
    sum = [decisions ? `${n(decisions)} to decide` : '', draftLines.length ? `${draftLines.length} to finish` : ''].filter(Boolean).join(', ') + (held ? ` · ${plural(held, 'student')} wait on them` : '');
    sheetContent = [
      lastDone ? undoLine(lastDone) : '',
      group('Late: the registrar cannot post until you decide', late, { late: true }),
      group(late.length ? 'To decide' : '', decide),
      group('Yours to finish', draftLines),
      !late.length && !decide.length && !draftLines.length ? empty('Nothing waits for you.', nextThing()) : '',
    ];
  }
  function nextThing() {
    const next = d.comingUp.find((x) => officeLayout || !['enrollEnd', 'dropDeadline'].includes(x.kind));
    if (next) return ` The next date is ${next.title.charAt(0).toLowerCase()}${next.title.slice(1)}, ${dayMonth(next.startDate)}.`;
    return officeLayout ? ' Document requests, assessments and grade sheets to post appear here as they come in.' : ' Grade sheets and grade changes appear here when they are sent to you.';
  }

  // ---------- the desk ----------
  const comingUp = d.comingUp.filter((x) => officeLayout || !['enrollEnd', 'dropDeadline'].includes(x.kind)).slice(0, 4).map((x) => {
    const inDays = inDaysWords(daysBetween(today, x.startDate));
    const detail = {
      noClasses: html`${x.endDate !== x.startDate ? `${weekday(x.startDate)} and ${weekday(x.endDate)}` : weekday(x.startDate)}, ${inDays} · no classes`,
      exam: x.endDate !== x.startDate ? html`${inDays} · to ${dayMonth(x.endDate)}` : inDays,
      enrollEnd: html`${inDays}${d.registration ? ` · ${plural(d.registration.assessed + d.registration.enlisted, 'student')} still to enroll officially` : ''}`,
      dropDeadline: html`${weekday(x.startDate)}, ${inDays}`,
      endDate: officeLayout ? (t?.startDate ? `Classes began on ${dayMonth(t.startDate)}` : inDays) : `${plural(d.sheets.total, 'grade sheet')} come to you after this`,
    }[x.kind];
    return { date: x.startDate, title: x.title, detail };
  });
  // The school calendar lives in the Admin panel (its Dashboard permission opens it).
  const comingBlock = comingUp.length ? block({ title: 'Coming up', link: ['admin', 'registrar'].includes(me.role) ? { href: '/admin/#/calendar', label: 'Calendar' } : null, id: 'dates-h' }, dates(comingUp)) : '';

  const reg = d.registration;
  const regTotal = reg ? reg.enrolled + reg.assessed + reg.enlisted : 0;
  const officeRail = [
    reg && regTotal ? block({ title: 'Registration', total: `${n(regTotal)} enlisted`, link: { href: '#/assessments', label: 'Assessments' }, id: 'reg-h' },
      val(n(reg.enrolled), 'officially enrolled'),
      html`<div style="margin-top:12px">${weight([{ value: reg.enrolled }, { value: reg.assessed }, { value: reg.enlisted }], `${n(reg.enrolled)} officially enrolled, ${n(reg.assessed)} assessed, ${n(reg.enlisted)} enlisted only`)}</div>`,
      rows([
        { title: html`${key(0)}Officially enrolled`, n: n(reg.enrolled), href: '#/assessments?status=enrolled' },
        { title: html`${key(1)}Assessed <small class="t-inline">· have not paid or confirmed</small>`, n: n(reg.assessed), href: '#/assessments?status=assessed' },
        { title: html`${key(2)}Enlisted only <small class="t-inline">· yours to assess</small>`, n: n(reg.enlisted), href: '#/assessments?status=enlisted' },
      ]),
      reg.none ? say(`${n(reg.none)} of the ${n(d.students)} students ${reg.none === 1 ? 'has' : 'have'} not enlisted.`) : '') : '',
    comingBlock,
  ];
  const risk = d.atRisk;
  const load = d.facultyLoad;
  const deanRail = [
    block({ title: 'Students in trouble', link: { href: '#/reports', label: 'Reports' }, id: 'risk-h' },
      stats([
        { value: n(risk.count), unit: `of ${n(d.students)}`, label: `general average worse than ${fmtGrade(risk.passingGrade)}` },
        { value: n(d.inc), unit: '', label: d.inc === 1 ? 'student with an INC' : 'students with an INC' },
      ]),
      risk.count ? say(`${cap(word(risk.atWorst))} ${risk.atWorst === 1 ? 'is' : 'are'} failing at 5.00${risk.count - risk.atWorst ? ` and ${word(risk.count - risk.atWorst)} ${risk.count - risk.atWorst === 1 ? 'is' : 'are'} between ${fmtGrade(risk.passingGrade)} and 5.00` : ''}.${risk.years.length === 1 ? ` ${risk.count === 1 ? 'The student is' : `All ${word(risk.count)} are`} in ${['', '1st', '2nd', '3rd'][risk.years[0]] || `${risk.years[0]}th`} year.` : ''}`) : say('No student\'s general average is below passing.'),
      risk.rows.length ? rows(risk.rows.map((s) => ({ title: s.name, detail: [`${s.program} ${s.yearLevel || ''}`.trim(), s.studentNo].filter(Boolean).join(' · '), ...averageWords(s.gwa, fmtGrade), href: `#/students/${s.id}` }))) : ''),
    load ? block({ title: 'Faculty load', id: 'load-h' },
      val(n(load.average), `units each on average, ${plural(load.teachers, 'teacher')}`),
      say(`${load.most.name} carries the most, ${plural(load.most.units, 'unit')}: ${word(load.most.sections)} sections and ${plural(load.most.students, 'student')}.`),
      load.least.name !== load.most.name ? say(`The lightest is ${load.least.name}, with ${plural(load.least.units, 'unit')}.`) : '') : '',
    comingBlock,
  ];

  // ---------- below the window ----------
  const progs = d.byProgram.filter((p) => p.students).sort((a, b) => b.official / b.students - a.official / a.students);
  const officialTotal = reg ? reg.enrolled : 0;
  const lt = d.lastTerm;
  const sheetsIn = d.sheets.posted + d.sheets.approved + d.sheets.submitted;
  const officeBelow = [
    reg && progs.length ? block({ title: 'Officially enrolled, by program', total: `${n(officialTotal)} of ${n(d.students)} students`, link: { href: '#/reports', label: 'Reports' }, id: 'prog-h' },
      progs.length > 1 ? say(`${progs.at(-1).code} is furthest behind, with ${progs.at(-1).official} of ${progs.at(-1).students}. ${progs[0].code} is furthest along, with ${progs[0].official} of ${progs[0].students}.`) : '',
      html`<div style="margin-top:14px">${bars(progs.map((p) => ({ label: p.code, detail: p.name ? `· ${p.name}` : '', value: (p.official / p.students) * 100, shown: `${p.official} of ${p.students}`, none: !p.official })), { max: 100 })}</div>`) : '',
    d.sheets.total ? block({ title: 'Grade sheets this term', total: `${n(d.sheets.posted)} of ${n(d.sheets.total)} posted`, link: { href: '#/grade-sheets', label: 'Grade sheets' }, id: 'sheets-h' },
      meter(d.sheets.posted, d.sheets.total, `${d.sheets.posted} of ${d.sheets.total} grade sheets posted`),
      say([
        sheetsIn ? `${[d.sheets.submitted && `${d.sheets.submitted} waiting for approval`, d.sheets.approved && `${d.sheets.approved} approved, to post`].filter(Boolean).join(', ') || 'All in are posted.'}` : t?.endDate && t.endDate > today ? `None is due yet: classes end on ${dayMonth(t.endDate)}.` : 'None is in yet.',
        lt?.total ? `From last term, ${lt.posted} of ${lt.total} ${lt.posted === 1 ? 'is' : 'are'} posted${lt.approved ? `, ${lt.approved} ${lt.approved === 1 ? 'waits' : 'wait'} for you to post` : ''}${lt.submitted ? ` and ${lt.submitted} ${lt.submitted === 1 ? 'is' : 'are'} with the dean` : ''}.` : '',
      ].filter(Boolean).join(' '))) : '',
  ];
  const deps = d.byDepartment;
  const deanBelow = [
    deps.length ? block({ title: 'Grade sheets due this term, by department', total: `${n(sheetsIn)} of ${n(d.sheets.total)} in`, link: { href: '#/grade-sheets', label: 'Grade sheets' }, id: 'dep-h' },
      say(sheetsIn ? `${n(sheetsIn)} of ${n(d.sheets.total)} are in. This is how many come to you from each department.` : `None is in yet${t?.endDate && t.endDate > today ? `: classes end on ${dayMonth(t.endDate)}` : ''}. This is how many will reach you from each department.`),
      html`<div style="margin-top:14px">${bars(deps.map((x) => ({ label: x.department, detail: x.teachers ? `· ${plural(x.teachers, 'teacher')}, ${n(x.enrolled)} enrolled` : '', value: x.sections, shown: `${x.sections} due` })))}</div>`) : '',
  ];

  // ---------- side sheets ----------
  const panels = [];
  if (records && r.office) {
    panels.push(panel({
      id: 'requests', fig: n(r.office), title: `Document request${r.office === 1 ? '' : 's'} to work on`,
      why: `${r.office === 1 ? `The request ${waited(r.oldestAt)}` : `Waiting ${ageOf(r.oldestAt) === 'today' ? 'since today' : `${ageOf(r.oldestAt)}, ${since(r.oldestAt)}`}`}. ${n(r.office + d.requestsUnpaid)} ${r.office + d.requestsUnpaid === 1 ? 'is' : 'are'} open: ${r.office === 1 ? 'this one is paid and waits' : `these ${word(r.office)} are paid and wait`} for the office${d.requestsUnpaid ? `; ${n(d.requestsUnpaid)} ${d.requestsUnpaid === 1 ? 'waits' : 'wait'} for the student to pay` : ''}.`,
      foot: html`${btn(`Open the ${r.office === 1 ? 'request' : `${n(r.office)} requests`}`, { href: '#/requests?status=open' })}${btn('Close', { second: true, attrs: 'data-close' })}`,
    }));
  }
  if (decides) {
    for (const s of d.submittedSheets.slice(0, 3)) {
      panels.push(panel({
        id: slug('sheet', s.code, s.section), fig: n(s.students), title: `Grade sheet, ${s.code} ${s.section}`,
        why: `The grade sheet ${waited(s.submittedAt)}${s.termEnded ? `, and ${s.termName} has ended` : ''}. The registrar cannot post these grades until you approve.`, whyLate: s.termEnded,
        context: `${[s.title, s.teacher, s.termName].filter(Boolean).join(' · ')}`,
        foot: html`${btn('Approve…', { attrs: `data-approve-sheet="${s.sheetId}" data-label="${s.code} ${s.section}"` })}${btn('Return to the teacher…', { second: true, attrs: `data-return-sheet="${s.sheetId}" data-label="${s.code} ${s.section}"` })}`,
      }));
    }
    for (const c of d.changes.filter((x) => !myChange(x)).slice(0, 3)) {
      panels.push(panel({
        id: slug('change', c.id.slice(0, 8)), fig: '1', title: `${c.kind === 'inc' ? 'INC completion' : 'Grade change'}: ${c.courseCode}, ${c.student.name}`,
        why: `The ${c.kind === 'inc' ? 'INC completion' : 'grade change'} ${waited(c.createdAt)}, asked by ${c.requestedBy}. Nothing changes on the record until you decide.`,
        body: html`
          <h3>The change</h3>
          <p class="t-change"><b class="from">${gradeWord(c.from)}</b><span>to</span><b>${gradeWord(c.to)}</b><span>${[c.to.percent != null ? `${c.to.percent}%` : '', c.to.remark === 'passed' ? 'passed' : c.to.remark === 'failed' ? 'failed' : ''].filter(Boolean).join(', ')}</span></p>
          <h3>The reason given</h3>
          <p class="t-quote">“${c.reason}”</p>
          <h3>The record</h3>
          ${kv([
            ['Student', [c.student.name, c.student.studentNo, `${c.student.program} ${c.student.yearLevel || ''}`.trim()].filter(Boolean).join(' · ')],
            ['Subject', [c.courseCode, c.courseTitle].filter(Boolean).join(', ')],
            ['Term', c.termName],
            ['Asked by', c.requestedBy],
          ])}
          <p class="t-say" style="margin-top:14px"><a class="t-link" href="#/students/${c.student.id}?tab=grades">Open the student record</a></p>`,
        foot: html`${btn('Approve…', { attrs: `data-change="${c.id}" data-decision="approve" data-label="${c.student.name}, ${c.courseCode}"` })}${btn('Reject…', { second: true, attrs: `data-change="${c.id}" data-decision="reject" data-label="${c.student.name}, ${c.courseCode}"` })}`,
      }));
    }
  }

  mount(el, dash(
    head({
      title,
      context: context0,
      actions: btn('Find a student', { second: true, href: '#/students' }),
    }),
    grid(
      col(
        sheet({ title: 'Waiting for you', sum, span: '' }, ...sheetContent),
        ...(officeLayout ? officeBelow : deanBelow),
      ),
      rail(...(officeLayout ? officeRail : deanRail)),
    ),
    panels,
  ));

  // Side sheets filled when they open, from the screens' own endpoints.
  const load_ = {};
  if (records && r.office) {
    load_.requests = async (body) => {
      const open = await api.get('/api/academic/requests?status=open');
      const STATE = { ready: 'To release', processing: 'Being prepared', paid: 'To prepare' };
      const office = open.filter((x) => STATE[x.status]).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      const unpaid = open.filter((x) => x.status === 'requested').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      const total = unpaid.reduce((s, x) => s + (Number(x.fee) || 0), 0);
      const label = (x) => `${x.typeLabel}${x.copies > 1 ? `, ${x.copies} copies` : ''} · ${x.student.name}`;
      mount(body, html`
        <h3>For the office, oldest first</h3>
        ${rows(office.map((x) => ({
          title: label(x),
          detail: html`${[x.refNo, x.purpose && `for ${x.purpose.charAt(0).toLowerCase()}${x.purpose.slice(1)}`, x.orNo && `O.R. ${x.orNo}`].filter(Boolean).join(' · ')}${x.holds.length ? html`<span class="t-flag"> · ${x.holds.map((h) => `${h.office.toLowerCase()} hold: ${h.reason.charAt(0).toLowerCase()}${h.reason.slice(1)}`).join('; ')}</span>` : ''}`,
          n: STATE[x.status], nNote: `${ageOf(x.createdAt)}, ${since(x.createdAt)}`, href: `#/requests?status=${x.status}`,
        })))}
        ${unpaid.length ? html`<h3>Waiting for payment at the cashier · ${money(total)}</h3>
        ${rows(unpaid.map((x) => ({ title: label(x), detail: [x.refNo, x.orderNo && `order of payment ${x.orderNo}`, `asked ${dayMonth(localYmd(x.createdAt))}`].filter(Boolean).join(' · '), n: money(x.fee), href: '#/requests?status=requested' })))}` : ''}`);
    };
  }
  if (decides) {
    for (const s of d.submittedSheets.slice(0, 3)) {
      load_[slug('sheet', s.code, s.section)] = async (body) => {
        const full = await api.get(`/api/academic/grade-sheets/${s.sectionId}`);
        const pass = ac.settings?.scalePassing ?? null;
        const f = sheetFindings(full.rows || [], pass);
        const top = Math.max(1, ...f.bands.map((b) => b.n));
        mount(body, html`
          <h3>Grades given</h3>
          ${bars(f.bands.map((b, i) => ({ label: b.label, value: b.n, shown: n(b.n), tone: i === 3 && b.n ? 'late' : '' })), { max: top })}
          ${say(`${n(f.passed)} passed and ${n(f.failed)} failed${f.inc ? `, ${n(f.inc)} INC` : ''}.${f.average != null ? ` The class average is ${f.average}%${pass != null ? `; passing is ${pass}%` : ''}.` : ''}`)}
          ${f.failed || f.notOfficial ? html`<h3>Worth a look before you approve</h3>` : ''}
          ${f.failed && f.near ? say(html`<strong>All ${n(f.failed)} failing grade${f.failed === 1 ? ' is' : 's are'} within 2 points of passing.</strong> You may want to ask the teacher about ${f.failed === 1 ? 'it' : 'them'}.`) : ''}
          ${f.failed ? rows(f.failingByPercent.map(([p, names]) => ({ title: p != null ? `${p}%` : 'No percentage', detail: list(names), n: `${names.length} at 5.00`, tone: 'late' }))) : ''}
          ${f.notOfficial ? say(html`<strong>${n(f.notOfficial)} of the ${n(full.rows.length)} ${f.notOfficial === 1 ? 'is' : 'are'} not officially enrolled.</strong> ${full.postOnlyOfficial ? 'Their grades stay off the record until they are.' : ''}`) : ''}
          <p class="t-say" style="margin-top:14px"><a class="t-link" href="#/grade-sheets/${s.sectionId}">Open the sheet with all ${n(full.rows.length)} rows</a></p>`);
      };
    }
  }
  // After a decision the side sheet closes (its Back step first); then the page is drawn again from the server, with
  // the result line at the top of the sheet, focused (dash.js redraw and focusResult).
  let changed = false;
  const layers = wireLayers(el, { query, load: load_, onClose: () => changed && ((changed = false), refresh()) });
  lastDone = ''; // said once, on the page drawn after the decision
  if (lastStale) {
    const stale = lastStale;
    lastStale = null;
    const p = el.querySelector(`.t-panel[data-layer="${CSS.escape(stale.layer)}"]`);
    if (p && layers.open(stale.layer)) p.querySelector('.t-panel-head').insertAdjacentHTML('beforeend', String(html`<p class="late t-stale" role="alert">${stale.text}</p>`));
    else {
      // No longer waiting for this person: the sentence stands where the result line goes, with the focus on it.
      el.querySelector('.t-sheet-head')?.insertAdjacentHTML('afterend', String(html`<p class="t-say late t-stale" role="alert" tabindex="-1">${stale.text}</p>`));
      el.querySelector('.t-stale')?.focus();
    }
  }

  // Decisions from the side sheets: the same endpoints and checks as the Grade sheets and Grade changes screens.
  // The question opens over the side sheet: Cancel or Esc keeps it open, with the focus back on the button.
  const refresh = () => {
    ctx.refreshBadges?.();
    redraw(); // the router draws the page again
  };
  const done = (text) => {
    lastDone = text;
    changed = true;
    layers.close(); // onClose draws the page again once the side sheet's step has gone
  };
  // Refused because what was shown changed: the side sheet closes, and opens again on the page drawn afresh.
  const stale = (err, from) => {
    if (err?.status !== 409) return false;
    lastStale = { layer: from.closest('.t-panel')?.dataset.layer || '', text: err.message };
    changed = true;
    layers.close();
    return true;
  };
  // What the side sheet showed, sent with the decision (the endpoint refuses if it is no longer so).
  const sheetSeen = (s) => (s ? { status: 'submitted', submittedAt: s.submittedAt, students: s.students } : undefined);
  const changeSeen = (c) => (c ? { status: 'pending', to: { grade: c.to?.grade ?? null, percent: c.to?.percent ?? null } } : undefined);
  el.onclick = async (e) => { // assigned, not added: one handler however often the page is drawn
    const ap = e.target.closest('[data-approve-sheet]');
    const ret = e.target.closest('[data-return-sheet]');
    const ch = e.target.closest('[data-change]');
    if (!ap && !ret && !ch) return;
    try {
      if (ap) {
        const s = d.submittedSheets.find((x) => x.sheetId === ap.dataset.approveSheet);
        if (!(await confirmDialog(`Approve the grade sheet of ${ap.dataset.label}? The registrar can then post the grades of its ${plural(s?.students ?? 0, 'student')} to their records.`, { confirmLabel: 'Approve', danger: false, title: 'Approve grade sheet' }))) return;
        ap.disabled = true;
        await api.post(`/api/academic/grade-sheets/${ap.dataset.approveSheet}/approve`, { expect: sheetSeen(s) });
        done(doneWords.approveSheet(ap.dataset.label, s?.students ?? 0));
      } else if (ret) {
        const s = d.submittedSheets.find((x) => x.sheetId === ret.dataset.returnSheet);
        // As Finance's "Return with a note…": what follows, the note checked here first, and its error tied to the field.
        const errId = `return-note-${ret.dataset.returnSheet}-err`;
        const { form } = modal({
          title: `Return ${ret.dataset.label} to the teacher`,
          subtitle: `It goes back to ${s?.teacher || 'the teacher'} to correct and submit again, with your note; the registrar cannot post it meanwhile.`,
          submitLabel: 'Return to the teacher',
          body: html`<label class="field"><span>What should be fixed?</span><textarea name="note" rows="3" maxlength="500" required aria-describedby="${errId}"></textarea></label>`,
          async onSubmit(f) {
            const note = f.querySelector('textarea').value.trim();
            if (!note) throw new Error('Write what should be fixed first: the teacher reads it with the grade sheet.');
            try {
              await api.post(`/api/academic/grade-sheets/${ret.dataset.returnSheet}/return`, { note, expect: sheetSeen(s) });
            } catch (err) {
              if (err?.status !== 409) throw err; // shown under the note: the endpoint's own refusal
              setTimeout(() => stale(err, ret)); // the question closes first, then the side sheet
              return;
            }
            done(doneWords.returnSheet(ret.dataset.label, s?.teacher));
          },
        });
        form.querySelector('.form-error').id = errId;
      } else if (ch) {
        const approve = ch.dataset.decision === 'approve';
        const c = d.changes.find((x) => x.id === ch.dataset.change);
        const what = c?.kind === 'inc' ? 'INC completion' : 'grade change';
        if (!(await confirmDialog(approve ? `Approve the ${what} for ${ch.dataset.label}? The record is updated at once.` : `Reject the ${what} for ${ch.dataset.label}? The record stays as it is.`, { confirmLabel: approve ? 'Approve' : 'Reject', danger: !approve, title: approve ? `Approve ${what}` : `Reject ${what}` }))) return;
        ch.disabled = true;
        await api.post(`/api/academic/changes/${ch.dataset.change}/${ch.dataset.decision}`, { expect: changeSeen(c) });
        done(doneWords.change(approve, what, ch.dataset.label, c && gradeWord(c.from), c && gradeWord(c.to)));
      }
    } catch (err) {
      if (stale(err, ap || ch)) return;
      if (ap) ap.disabled = false;
      if (ch) ch.disabled = false;
      toast(err.message, 'error');
    }
  };
  return () => layers();
}

// HR dashboard, the day sheet: what people wait on HR for, by person and age ("Waiting for you"); who is in
// today and who is not, by name; what is coming up; employees by office and the plantilla below.
// The payroll staff's dashboard (same route, chosen by permission) is payroll-dashboard.js.
import { api } from '../../api.js';
import { ctx } from '../../shell.js';
import { html, mount, fmtTime, toast, confirmDialog } from '../../ui.js';
import { can } from '../state.js';
import { viewAttachment } from '../attachments.js';
import { entryLabel } from '/shared/merf.js';
import { dash, head, grid, col, rail, sheet, group, line, empty, passedOn, undoLine, block, say, stats, rows, row, dates, meter, bars, fold, btn, kv, panel, wireLayers, redraw, loadingSheet, failedSheet, plural, ageWords, dueWords, dueTone, daysBetween } from '../../dash.js';
import { payrollDashboardView, isPayrollDesk } from './payroll-dashboard.js';

import { dm, wdm, range, greeting, firstName, minutes, listWords, typeWords, ukDates, asOfWords, failedWords } from './day-words.js';

// When it was filed, as the side sheet and the ATLAS home say it: "filed 13 December", or "filed today" (a request
// is never filed on a day still to come).
const filed = (r, today) => (r.filedOn && r.filedOn < today ? `filed ${dm(r.filedOn)}` : 'filed today');
// A leave starts on a date: late from that day on, soon within 7 days (dash.js dueTone, the one rule for dates).
// A correction (MERF) has no date to meet; it is late only once it has been escalated for waiting.
const requestTone = (r, today) => (r.kind === 'merf' ? (r.escalatedAt ? 'late' : '') : dueTone(daysBetween(today, r.startDate)));

// One leave, remote-work or attendance-correction (MERF) request: its line and its side sheet, which repeats
// the line's figure ("4"). The line says "Days of leave for Cecilia Navarro"; only the side sheet, opened by the
// one deciding it, names the type ("Days of sick leave for Cecilia Navarro") with the reason and certificate: a
// leave type can say something about a person's health or family that the open dashboard should not show.
const requestWhat = (r, typed) => (r.kind === 'remote' ? 'remote work' : typed ? typeWords(r.typeName, true) : 'leave');
function requestTitle(r, typed = false) {
  if (r.kind === 'merf') return `Attendance correction for ${r.name}`;
  return `${r.days === 1 ? 'Day' : 'Days'} of ${requestWhat(r, typed)} for ${r.name}`;
}
// The times an approved correction writes into the attendance record: "time in 8:00 AM and time out 5:00 PM".
const merfTimes = (r) => (r.missing || []).map((k) => `${entryLabel(k).toLowerCase()} ${fmtTime(r.entries?.[k])}`);
const requestFig = (r) => (r.kind === 'merf' ? '1' : r.days ?? '');
// The same request in a sentence, names as on the record: "1 day of vacation leave for Mark Torres" (in the
// side sheet's question), "1 day of leave for Mark Torres" (in the result line on the sheet).
const requestWords = (r, typed = false) => (r.kind === 'merf' ? `the attendance correction for ${r.name}` : `${plural(r.days, 'day')} of ${requestWhat(r, typed)} for ${r.name}`);
// What the last Approve did, shown at the top of the sheet once the page is drawn again (and focused there):
// "Approved 1 day of vacation leave for Mark Torres · 14 days left." (the balance after it, or what it changed).
let lastDone = '';
function doneEffect(r) {
  const b = r.balance;
  if (r.kind === 'leave' && b) return b.remaining >= 0 ? `${plural(+b.remaining.toFixed(3), 'day')} of that leave left` : `${plural(+(-b.remaining).toFixed(3), 'day')} without pay`;
  return r.kind === 'merf' ? 'the times are in the attendance record' : 'in the attendance record';
}
function requestLine(r, today) {
  const startsIn = daysBetween(today, r.startDate);
  return line({
    fig: requestFig(r),
    title: requestTitle(r),
    where: 'Leave & approvals',
    detail: [r.office, r.kind === 'merf' ? `${r.no ? `${r.no}, ` : ''}${dm(r.startDate)}` : range(r.startDate, r.endDate)].filter(Boolean).join(' · '),
    // The start in the due words ("in 5 days", "starts today", "began 13 December"; the ATLAS home's words), then
    // when it was filed.
    when: r.kind === 'merf' ? (r.waitingDays ? ageWords(r.waitingDays) : 'today') : startsIn < 0 ? `began ${dm(r.startDate)}` : startsIn === 0 ? 'starts today' : startsIn === 1 ? 'starts tomorrow' : dueWords(startsIn),
    whenNote: filed(r, today),
    tone: requestTone(r, today),
    opens: `req-${r.id}`,
  });
}
function requestPanel(r, today) {
  const startsIn = daysBetween(today, r.startDate);
  const own = r.employeeId && r.employeeId === ctx.info?.employee?.id;
  const when = r.kind === 'merf' ? (r.waitingDays ? `It has waited ${ageWords(r.waitingDays)}.` : '') : startsIn < 0 ? `It began on ${dm(r.startDate)}.` : startsIn === 0 ? 'It starts today.' : startsIn === 1 ? 'It starts tomorrow.' : `It starts ${dueWords(startsIn)}.`;
  const reminded = r.escalatedAt ? ' It has been escalated for waiting.' : r.remindedAt ? `; a reminder reached you ${r.remindedAt.slice(0, 10) === today ? 'today' : `on ${dm(r.remindedAt.slice(0, 10))}`}.` : '.';
  // "Filed today" also when the record's date is later than today (a request is never filed in the future).
  const why = `${when ? `${when} ` : ''}Filed ${r.filedOn && r.filedOn < today ? `on ${dm(r.filedOn)}` : 'today'}${reminded}`.replace('..', '.');
  const b = r.balance;
  const balance = b && r.kind === 'leave'
    ? html`<h3>${typeWords(r.typeName)} balance</h3>
      ${rows([{ title: 'After this leave', detail: `${plural(+(b.remaining + r.days).toFixed(3), 'day')} left now`, n: `${+b.remaining.toFixed(3)} of ${+b.credits.toFixed(3)} left`, cls: 'has-meter' }])}
      ${meter(Math.max(0, b.remaining), b.credits, `${+b.remaining.toFixed(3)} of ${+b.credits.toFixed(3)} days left after this leave`)}
      ${say(b.remaining >= 0 ? `The balance covers ${r.days === 1 ? 'the day' : `all ${plural(r.days, 'day')}`}${b.paid ? ', so the leave is with pay' : ''}.` : `The balance is short by ${plural(+(-b.remaining).toFixed(3), 'day')}: those days would be without pay.`, b.remaining >= 0 ? '' : 'late')}`
    : '';
  const office = r.office
    ? r.colleagues === 0
      ? `${r.firstName} is the only employee in the ${r.office}: it has nobody else on ${r.days === 1 ? 'that day' : `those ${plural(r.days, 'day')}`}.`
      : `${plural(r.colleagues, 'other employee')} in the ${r.office}; ${r.away.filter((a) => a.sameOffice).length || 'none'} of them away then.`
    : '';
  const body = html`
    ${kv([
      [r.kind === 'merf' ? 'Day' : 'Dates', r.kind === 'merf' ? wdm(r.startDate) : r.startDate === r.endDate ? wdm(r.startDate) : `${wdm(r.startDate)} to ${wdm(r.endDate)}`],
      ...(r.kind === 'merf' ? (r.missing || []).map((k) => [entryLabel(k), fmtTime(r.entries?.[k])]) : []),
      r.kind !== 'merf' && r.days != null && ['Working days', String(r.days)],
      r.reason && ['Reason', r.reason],
      r.kind === 'merf' && r.no && ['Number', r.no],
      r.attachment ? ['Certificate', html`<button type="button" class="t-link" data-cert="${r.id}">${r.attachment.name}</button>`] : r.certificateRequired ? ['Certificate', 'Required for this many days, not attached yet'] : null,
    ])}
    ${balance}
    ${r.kind !== 'merf' ? html`<h3>Others away then</h3>
      ${r.away.length ? rows(r.away.map((a) => ({ title: a.name, detail: `${a.office || 'No office'} · ${a.kind === 'remote' ? 'remote work' : 'on leave'}, approved`, n: range(a.startDate, a.endDate) }))) : say('Nobody else at the campus is on approved leave or remote work on those days.')}
      ${office ? say(office) : ''}` : ''}`;
  return panel({
    id: `req-${r.id}`,
    fig: requestFig(r),
    title: requestTitle(r, true),
    why,
    whyLate: requestTone(r, today) === 'late',
    context: [r.position, r.office].filter(Boolean).join(' · '),
    body,
    foot: html`${own ? '' : btn('Approve…', { attrs: `data-approve="${r.id}"` })}${btn('Open in Leave & approvals', { href: '#/leave', second: !own })}`,
  });
}

export async function dashboardView(el, params, query) {
  // Payroll staff get their own dashboard on the same route (payroll-dashboard.js).
  if (isPayrollDesk()) return payrollDashboardView(el, params, query);
  let layers = null;
  const title = `${greeting()}, ${firstName()}`;
  // The line under the greeting, the same while the page reads, when it cannot be read and once it is read: all of
  // it from what the browser knows (dash.js convention; the Admin dashboard's line).
  const context = ['Human resources', ctx.info?.campusName, ctx.info?.branding?.termName, asOfWords()].filter(Boolean).join(' · ');
  async function load(q) {
    let d;
    try {
      d = await api.get('/api/hris/dashboard');
    } catch (err) {
      if (err?.status === 401) throw err; // signed out: the app frame asks to sign in again
      layers?.();
      layers = null;
      mount(el, failedSheet(title, failedWords(err), { context }));
      return;
    }
    layers?.();
    render(d);
    lastDone = '';
    // After an Approve the side sheet closes (its Back step first), then the router draws the page again,
    // and the focus goes to the result line (dash.js redraw and focusResult).
    layers = wireLayers(el, { query: q, onClose: () => changed && ((changed = false), redraw()) });
  }
  let changed = false;
  function render(d) {
    const w = d.work || {};
    const t = d.today;
    const today = d.date;
    const requests = w.requests || [];
    const overdue = w.overdue || [];
    const lateReq = requests.filter((r) => r.kind !== 'merf' && daysBetween(today, r.startDate) < 0);
    const waitReq = requests.filter((r) => !lateReq.includes(r));
    const recruit = w.recruitment || [];
    const inProgress = recruit.reduce((a, o) => a + o.inProgress, 0);
    const ld = w.ld;
    // A clearance is due by the person's last day: "in 14 days · last day 31 December" (dueTone), and once that day
    // has come it is late, "3 days · last day 14 December".
    const clearances = (w.clearances || []).map((c) => ({ c, left: daysBetween(today, c.separationDate) }));
    const clearanceLine = ({ c, left }) => line({
      fig: '1', title: `Clearance to complete for ${c.name}`, where: 'Clearances',
      detail: `${c.reason ? `${c.reason.toLowerCase()} on ${dm(c.separationDate)}` : `leaving on ${dm(c.separationDate)}`} · ${c.cleared} of ${c.total} offices have cleared${c.files ? '' : ' · no signed clearance attached'}`,
      when: left < 0 ? ageWords(-left) : dueWords(left), whenNote: `last day ${dm(c.separationDate)}`, tone: dueTone(left), href: '#/clearances',
    });
    const lateLines = [
      ...overdue.map((x) => line({
        fig: '1', title: `${x.ruleName} to prepare`, where: 'Due dates',
        detail: `${x.employee.name} · ${ukDates(x.detail)}`,
        when: plural(-x.daysLeft, 'day'), whenNote: `due ${dm(x.due)}`, tone: 'late', href: '#/due-dates',
      })),
      ...lateReq.map((r) => requestLine(r, today)),
      ...clearances.filter((x) => x.left < 0).map(clearanceLine),
    ];
    const waitLines = [
      ...waitReq.map((r) => requestLine(r, today)),
      ...clearances.filter((x) => x.left >= 0).map(clearanceLine),
      inProgress ? line({
        fig: inProgress, title: `${inProgress === 1 ? 'Applicant' : 'Applicants'} to move forward`, where: 'Recruitment',
        detail: recruit.map((o) => `${o.inProgress} for ${o.title}${Object.keys(o.byStage).length === 1 ? ` (${Object.keys(o.byStage)[0].toLowerCase()})` : ''}`).join(' · '),
        // The first opening to close: "in 21 days · closes 7 January" (the opening is named in the detail).
        when: recruit[0].closingDate ? dueWords(daysBetween(today, recruit[0].closingDate)) : 'no closing date', whenNote: recruit[0].closingDate ? `closes ${dm(recruit[0].closingDate)}` : '',
        tone: recruit[0].closingDate ? dueTone(daysBetween(today, recruit[0].closingDate)) : '', href: '#/recruitment',
      }) : '',
      ld?.total ? line({
        fig: ld.total, title: 'Learning and development to review', where: 'Learning & development',
        detail: [ld.applications && plural(ld.applications, 'training application'), ld.idps && plural(ld.idps, 'development plan'), ld.records && plural(ld.records, 'training record') + ' to verify'].filter(Boolean).join(', '),
        when: 'no deadline', href: '#/ld',
      }) : '',
    ].filter(Boolean);
    const setup = d.unlinkedSetup && d.unlinked
      ? line({ fig: d.unlinked, title: `${d.unlinked === 1 ? 'Employee' : 'Employees'} without a sign-in account`, detail: 'No self-service for them yet: link a Learn account or create one from the record', quiet: true, href: '#/employees' })
      : '';
    const items = lateLines.length + waitLines.length;
    const sum = [items ? `${plural(items, 'item')}${lateLines.length ? `, ${lateLines.length} late` : ''}` : '', setup ? `${plural(d.unlinked, 'account')} to set up` : ''].filter(Boolean).join(' · ');
    const next = [...(w.dueSoon || []).map((x) => ({ date: x.due, text: `${x.employee.name}'s ${x.ruleName.toLowerCase()} on ${dm(x.due)}` })), ...(d.upcoming || []).map((u) => ({ date: u.startDate, text: `${u.name} ${u.kind === 'remote' ? 'works remotely' : 'on leave'} from ${dm(u.startDate)}` }))].sort((a, b) => a.date.localeCompare(b.date))[0];

    // In today: who is not in yet past their start, who came in late, and who is not expected yet.
    const past = (w.notIn || []).filter((x) => x.minutesPast > 0);
    const later = (w.notIn || []).filter((x) => !x.minutesPast);
    const laterWords = (() => {
      if (!later.length) return '';
      const cls = later.filter((x) => x.why === 'class' || x.why === 'shift');
      const flex = later.filter((x) => x.why === 'flex');
      const parts = [
        ...cls.map((x) => `${x.name} ${x.why === 'class' ? 'teaches' : 'starts'} at ${fmtTime(x.start)}`),
        flex.length ? `${listWords(flex.map((x) => x.name))} ${flex.length === 1 ? 'is' : 'are'} on flexible time` : '',
      ].filter(Boolean);
      return `${later.length === (w.notIn || []).length ? `The ${plural(later.length, 'person')} not in yet ${later.length === 1 ? 'is' : 'are'}` : `The other ${later.length} ${later.length === 1 ? 'is' : 'are'}`} not expected yet: ${parts.join('; ')}.`;
    })();
    const leaveWords = t.onLeave ? `${plural(t.onLeave, 'person is', 'people are')} on leave.` : 'Nobody is on leave.';
    const remoteWords = t.remote ? ` ${plural(t.remote, 'person works', 'people work')} remotely.` : '';
    const inToday = block({ title: 'In today', total: `${t.scheduled} scheduled`, link: can('attendance.view') ? { href: `#/dtr?from=${today}&to=${today}`, label: 'Attendance' } : null },
      stats([{ value: t.present, label: 'clocked in' }, { value: t.late, label: 'of them late' }, { value: t.notIn.length, label: 'not in yet' }]),
      past.length ? fold({ label: `Past their start`, n: html`<span class="t-flag">${past.length} not in</span>` }, rows(past.map((x) => ({ title: x.name, detail: `${x.position}${x.position ? ' · ' : ''}${x.why === 'class' ? 'first class' : 'shift'} at ${fmtTime(x.start)}`, n: minutes(x.minutesPast), tone: 'late', href: can('employees.view') ? `#/employees/${x.id}` : '' })))) : '',
      d.lateToday?.length ? fold({ label: 'Came in late', n: plural(d.lateToday.length, 'person', 'people') }, rows(d.lateToday.map((x) => ({ title: x.name, detail: `${x.position}${x.position ? ' · ' : ''}in at ${fmtTime(x.timeIn)}`, n: minutes(x.lateMinutes), href: can('employees.view') ? `#/employees/${x.id}` : '' })))) : '',
      say(`${laterWords} ${leaveWords}${remoteWords}`.trim()));

    const coming = [
      // On leave, never which leave (the type stays in the request's own side sheet).
      ...(d.upcoming || []).map((u) => ({ date: u.startDate, title: `${u.name} ${u.kind === 'remote' ? 'works remotely' : 'on leave'}`, detail: `${plural(u.days, 'day')} · approved` })),
      ...(w.clearances || []).filter((c) => daysBetween(today, c.separationDate) >= 0 && daysBetween(today, c.separationDate) <= 30).map((c) => ({ date: c.separationDate, title: `${c.name}'s last day`, detail: `${c.reason || 'Separation'} · clearance ${c.cleared} of ${c.total}` })),
      ...(w.dueSoon || []).map((x) => ({ date: x.due, title: `${x.employee.name}, ${x.ruleName.toLowerCase()}`, detail: html`${ukDates(x.detail)} · ${dueTone(x.daysLeft) ? html`<span class="${dueTone(x.daysLeft) === 'late' ? 't-flag' : 't-soon'}">${dueWords(x.daysLeft)}</span>` : dueWords(x.daysLeft)}` })),
    ].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5);
    // "All N": the due dates behind the link (late, and the next 30 days, as the page opens with ?window=30).
    const dueN = overdue.length + (w.dueSoon || []).length;
    const comingUp = block({ title: 'Coming up', link: can('hris.due') && dueN ? { href: '#/due-dates?window=30', label: html`All ${dueN}<span class="sr-only"> due dates</span>` } : null },
      coming.length ? dates(coming) : say('Nothing in the next two weeks: no approved leave, last days or due dates.'));

    const offices = d.byDepartment || [];
    const top = offices.slice(0, 5);
    const rest = offices.slice(5);
    const restWords = (() => {
      if (!rest.length) return '';
      const byN = new Map();
      for (const [name, n] of rest) byN.set(n, [...(byN.get(n) || []), name]);
      return [...byN].map(([n, names]) => (names.length <= 2 ? `${listWords(names)} ${names.length === 1 ? 'has' : 'have'} ${n}${names.length > 1 ? ' each' : ''}` : `${names.length} more offices have ${n}`)).join(', and ') + '.';
    })();
    const hired = d.hiredSince || [];
    const officesBlock = offices.length ? block({ title: 'Employees by office', total: `${d.headcount} active, ${d.teaching} teaching`, link: can('employees.view') ? { href: '#/employees', label: 'Employees' } : null },
      bars(top.map(([label, n]) => ({ label, value: n }))),
      say([restWords, hired.length ? `${hired.length === 1 ? `${hired[0].name} was hired` : `${hired.length} people were hired`} in the last 30 days${hired.length === 1 ? `, on ${dm(hired[0].hireDate)}` : ''}.` : ''].filter(Boolean).join(' '))) : '';
    const p = d.plantilla;
    const plantillaBlock = p ? block({ title: 'Plantilla', link: { href: '#/plantilla', label: 'Plantilla' } },
      rows([{ title: 'Items filled', n: `${p.filled} of ${p.items}`, cls: 'has-meter' }]),
      meter(p.filled, p.items, `${p.filled} of ${p.items} plantilla items filled`),
      say([
        p.vacant ? `${plural(p.vacant, 'item is', 'items are')} vacant${p.vacancies.every((v) => v.posted) ? `, and ${p.vacant === 1 ? 'it has' : 'all have'} an opening posted` : p.vacancies.some((v) => v.posted) ? ` and ${p.vacancies.filter((v) => v.posted).length} of those have an opening posted; ${listWords(p.vacancies.filter((v) => !v.posted).map((v) => v.title))} ${p.vacancies.filter((v) => !v.posted).length === 1 ? 'has' : 'have'} none yet` : ', with no opening posted'}.` : 'No item is vacant.',
        p.unfunded ? `${plural(p.unfunded, 'item is', 'items are')} unfunded.` : '',
      ].filter(Boolean).join(' '))) : '';

    mount(el, dash(
      head({ title, context }),
      grid(
        col(
          sheet({ title: 'Waiting for you', sum, span: '' },
            lastDone ? undoLine(lastDone) : '',
            group('Late', lateLines, { late: true }),
            group(lateLines.length ? 'Waiting' : '', waitLines),
            items ? '' : empty('Nothing waits for you.', next ? ` The next thing is ${next.text}.` : ' No request, due date, clearance or application is waiting.'),
            passedOn('Set-up, whenever there is time:', setup ? [setup] : [])),
          officesBlock),
        rail(inToday, comingUp, plantillaBlock)),
      requests.map((r) => requestPanel(r, today))));

    // Approve from the side sheet (the Leave & approvals rule and check: POST /api/hris/requests/:id/approve).
    // It asks first, naming who, what, the dates and the balance after; there is no undo.
    el.querySelectorAll('[data-approve]').forEach((b) => b.addEventListener('click', async () => {
      const r = requests.find((x) => x.id === b.dataset.approve);
      const dates = r.startDate === r.endDate ? wdm(r.startDate) : `${wdm(r.startDate)} to ${wdm(r.endDate)}`;
      const bal = r.balance && r.kind === 'leave'
        ? r.balance.remaining >= 0
          ? ` ${typeWords(r.typeName)} left after it: ${+r.balance.remaining.toFixed(3)} of ${plural(+r.balance.credits.toFixed(3), 'day')}.`
          : ` The balance is short by ${plural(+(-r.balance.remaining).toFixed(3), 'day')}: those days would be without pay.`
        : '';
      const ok = await confirmDialog(`Approve ${requestWords(r, true)}, ${r.kind === 'merf' ? `for ${dates}: ${listWords(merfTimes(r))}` : dates}?${bal} ${r.firstName || r.name} is told at once, and it goes into the attendance record.`, { confirmLabel: 'Approve', danger: false, title: r.kind === 'merf' ? 'Approve attendance correction' : `Approve ${r.kind === 'remote' ? 'remote work' : 'leave'}` });
      if (!ok) return;
      b.disabled = true;
      try {
        // what this side sheet showed: the server refuses (409) when the request changed since (hris-leave.js checkSeen)
        const saved = await api.post(`/api/hris/requests/${r.id}/approve`, { expect: { status: 'pending', startDate: r.startDate, endDate: r.endDate, days: r.days, ...(r.kind === 'merf' ? { entries: r.entries } : { typeName: r.typeName }) } });
        lastDone = `Approved ${requestWords(r)} · ${doneEffect(r)}.`;
        if (saved.warning) lastDone += ` ${saved.warning}`; // days already paid: the payslips stay
        changed = true;
        layers?.close(); // onClose draws the page again once the side sheet's step has gone
      } catch (err) {
        toast(err.message, 'error');
        b.disabled = false;
        // changed since the page was read (409): the page is drawn again on the request as it is now
        if (err?.status === 409) { changed = true; layers?.close(); }
      }
    }));
    el.querySelectorAll('[data-cert]').forEach((b) => b.addEventListener('click', () => viewAttachment(`/api/hris/requests/${b.dataset.cert}/attachment`).catch((err) => toast(err.message, 'error'))));
  }
  mount(el, loadingSheet(title, { context }));
  await load(query);
  return () => layers?.();
}

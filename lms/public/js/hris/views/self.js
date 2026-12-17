// Employee self-service: own clock, attendance, requests, payslips and profile.
// From the Lancaster ERP (public/js/views/self.js there).
import { api } from '../../api.js';
import { ctx, pageHead, openChangePassword } from '../../shell.js';
import { icon } from '../../icons.js';
import { computeEntry, scheduleFor, currentPeriod, dayBlocks } from '/shared/calc.js';
import { workDates, needsCertificate } from '/shared/leave.js';
import { html, raw, mount, money, fmtDate, fmtTime, fmtMinutes, badge, toast, today, WEEKDAYS, modal, confirmDialog, initials, addDays } from '../../ui.js';
import { iconSvg } from '../../icons.js';
import { dash, head, grid, col, rail, sheet, group, line, passedOn, undoLine, block, say, stats, rows, dates, meter, weight, key, btn, kv, popover, panel, wireLayers, focusResult, loadingSheet, failedSheet, plural, ageWords, dueWords, dueTone, daysBetween } from '../../dash.js';
import { manilaClock } from '/shared/home-today.js';
import { dm, wdm, range, dayList, listWords, greeting, firstName, minutes, hmWords, typeWords, todayYmd, failedWords } from './day-words.js';
import { hr, leaveName, can, clickableRows } from '../state.js';
import { statusBadge, kindBadge, dateRange, certificateCell, requestCell, waitingCell } from './leave.js';
import { entryFields, entryLabel, merfWindowStart, MERF_REASON_MAX } from '/shared/merf.js';
import { ACCEPT, prepareUpload, viewAttachment } from '../attachments.js';
import { payslipCard } from './payroll.js';
import { LOCATION_NOTICE } from '../geo.js';
import { clockFromButton, confirmEarlyOut } from '../../account/clock.js';
import { workExperienceCard } from '../work-experience.js';
import { myAppointmentPapersCard } from './appointment.js';
import { myDueDatesCard } from './due-dates.js';
import { formLink } from '../../forms.js';
import { myAwardsCard } from './performance.js';
import { myClearanceCard } from './clearance.js';


const attendanceRows = (entries, emp) => {
  const schedule = scheduleFor(emp, hr.settings);
  return entries.map((e) => ({ entry: e, calc: computeEntry(e, schedule, hr.settings) }));
};

function summary(rows) {
  const total = (k) => rows.reduce((a, r) => a + r.calc[k], 0);
  return html`<div class="stats small">
    <div><small>Days worked</small><strong>${rows.filter((r) => r.entry.type === 'work').length}</strong></div>
    <div><small>Hours worked</small><strong>${fmtMinutes(total('workedMinutes'))}</strong></div>
    <div><small>Late</small><strong>${fmtMinutes(total('lateMinutes'))}</strong></div>
    <div><small>Undertime</small><strong>${fmtMinutes(total('undertimeMinutes'))}</strong></div>
    <div><small>Overtime (approved)</small><strong>${fmtMinutes(rows.filter((r) => r.entry.otApproved).reduce((a, r) => a + r.calc.overtimeMinutes, 0))}</strong></div>
    <div><small>Leave days</small><strong>${rows.filter((r) => r.calc.leave).length}</strong></div>
  </div>`;
}

// The DTR's time columns: In and Out, or with the lunch break recorded (HR settings), In, Lunch out,
// Lunch in and Out, as on CS Form 48 (AM arrival and departure, PM arrival and departure).
export const lunchColumns = () => Boolean(hr.settings?.recordLunch);
export const timeHeads = () => (lunchColumns()
  ? html`<th>In</th><th title="AM departure">Lunch out</th><th title="PM arrival">Lunch in</th><th>Out</th>`
  : html`<th>In</th><th>Out</th>`);
// A day corrected by an approved MERF: the number on the entry it gave, with what it gave, who
// approved it and when (the day's trail, entry.corrections).
export const merfLabel = (no) => (/^MERF/i.test(no || '') ? no : `MERF ${no}`);
const merfTitle = (c) => `${merfLabel(c.no)}: ${c.fields.map((f) => `${f.label} ${f.to} (${f.from ? `was ${f.from}` : 'was missing'})`).join(', ')}; approved by ${c.approvedByName} on ${fmtDate(String(c.approvedAt).slice(0, 10))}`;
export const merfMark = (c) => html`<span class="badge amber merf-mark" title="${merfTitle(c)}">${merfLabel(c.no)}</span>`;
const missingTime = html`<span class="muted" title="Not recorded">—</span>`;
// One DTR row (shared with the HR attendance screen).
export function dtrCells(e, c, { overtimeAction = null } = {}) {
  const lunch = lunchColumns();
  const span = lunch ? 4 : 2;
  if (c.leave) return html`<td colspan="${span}" data-label="Day">${badge(leaveName(e), c.paidLeave ? 'blue' : 'gray')}${c.paidLeave ? '' : html` <small>unpaid</small>`}</td><td class="num">—</td><td class="num">—</td><td class="num">—</td><td class="num">—</td>`;
  if (e.remote && !e.timeIn) return html`<td colspan="${span}" data-label="Day">${badge('Remote work', 'blue')} <small>full day</small></td><td class="num">${fmtMinutes(c.workedMinutes)}</td><td class="num">—</td><td class="num">—</td><td class="num">—</td>`;
  // An entry a MERF gave: marked with its number (on the first such entry of that MERF).
  const shown = new Set();
  const mark = (k) => {
    const x = (e.corrections || []).filter((y) => y.fields.some((f) => f.field === k)).at(-1);
    if (!x) return '';
    const first = !shown.has(x.no);
    shown.add(x.no);
    return first ? merfMark(x) : html`<span class="merf-dot" title="${merfTitle(x)}" aria-label="${merfTitle(x)}">●</span>`;
  };
  const fixed = (k) => ((e.corrections || []).some((x) => x.fields.some((f) => f.field === k)) ? 'merf-fixed' : '');
  return html`<td class="${fixed('timeIn')}">${fmtTime(e.timeIn)}${e.remote ? html` ${badge('Remote', 'blue')}` : ''}${mark('timeIn')}</td>
    ${lunch ? html`<td class="${fixed('lunchOut')}">${e.lunchOut ? fmtTime(e.lunchOut) : missingTime}${mark('lunchOut')}</td><td class="${fixed('lunchIn')}">${e.lunchIn ? fmtTime(e.lunchIn) : missingTime}${mark('lunchIn')}</td>` : ''}
    <td class="${fixed('timeOut')}">${c.open ? badge('Open', 'amber') : fmtTime(e.timeOut)}${mark('timeOut')}</td>
    <td class="num">${fmtMinutes(c.workedMinutes)}</td>
    <td class="num ${c.lateMinutes ? 'warn' : ''}">${fmtMinutes(c.lateMinutes)}</td>
    <td class="num ${c.undertimeMinutes ? 'warn' : ''}">${fmtMinutes(c.undertimeMinutes)}</td>
    <td class="num">${c.overtimeMinutes ? html`${fmtMinutes(c.overtimeMinutes)} ${e.otApproved ? badge('Approved', 'green') : overtimeAction ? overtimeAction(e) : badge('Pending', 'amber')}` : '—'}</td>`;
}
export const dayCell = (e, c) => html`<td><strong>${fmtDate(e.date, { month: 'short', day: 'numeric' })}</strong> <span class="muted small">${WEEKDAYS[new Date(`${e.date}T00:00`).getDay()]}</span>${c.restDay ? html` ${badge('Rest day', 'gray')}` : ''}</td>`;

// My day, the employee's own day sheet: the one clock action that can be pressed now (the same clock as the
// ATLAS home's Today line, account/clock.js), a work day with no record and what it cost, the latest payslip,
// the person's own requests; today's shift or teaching load, leave left and this pay period on the desk.
// Teachers paid by their teaching load see today's classes first.
export async function meHomeView(el, _params, query = {}) {
  let layers = null;
  let timer = null;
  const nowFig = () => new Date().toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });
  // The line under the greeting, the same while the page reads, when it cannot be read and once it is read: the
  // person's position, office and campus as the app knows them, and today's date (Philippine time).
  const me = ctx.info?.employee;
  const headLine = (e = me) => [e?.position || (e ? 'Employee' : ''), e?.department, e?.campusName, wdm(todayYmd())].filter(Boolean).join(' · ');
  const waitHead = { context: headLine(), sheetTitle: 'Your day' };

  async function render(q = {}) {
    let d;
    let emp;
    let board;
    try {
      [d, emp, board] = await Promise.all([
        api.get('/api/hris/me/day'),
        api.get('/api/hris/me/profile'),
        ctx.info?.assessor?.toDo ? api.get('/api/hris/assess').catch(() => null) : null,
      ]);
    } catch (err) {
      if (err?.status === 401) throw err; // signed out: the app frame asks to sign in again
      layers?.();
      layers = null;
      clearInterval(timer);
      mount(el, failedSheet(`${greeting()}, ${firstName()}`, failedWords(err), waitHead));
      return false;
    }
    const s = d.schedule;
    const c = d.clock;
    const open = c.open;
    const todays = c.todays;
    const remoteToday = todays?.remote && !todays.timeIn;
    const t = d.date;
    const nowMin = (() => {
      const n = manilaClock(new Date()); // Philippine time, as the schedule and the server are
      return n.hour * 60 + n.minute;
    })();
    const toMin = (hhmm) => (hhmm ? Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)) : null);

    // ----- The clock line: one action at a time (the same rules as before: account/clock.js) -----
    const canIn = !open && (!todays || remoteToday);
    const blocks = d.today.blocks;
    const nextBlock = blocks.find((b) => toMin(b.start) > nowMin);
    const nowBlock = blocks.find((b) => toMin(b.start) <= nowMin && nowMin < toMin(b.end));
    let title;
    let detail;
    let when = '';
    let whenNote = '';
    let tone = '';
    // Half the shift (or of the day's classes) gone with no time in: the person most likely forgot to clock in, so
    // the first thing to offer is to fix today's record (the missing time entries request); Clock in stays second.
    let fixToday = false;
    if (open) {
      const lunch = open.lunchOut && !open.lunchIn;
      title = lunch ? `On lunch break since ${fmtTime(open.lunchOut)}` : `Working since ${open.date === t ? '' : `${dm(open.date)}, `}${fmtTime(open.timeIn)}`;
      const sofar = open.date === t ? (nowMin - toMin(open.timeIn) < 1 ? 'just started' : `${hmWords(nowMin - toMin(open.timeIn))} so far`) : 'still clocked in from that day: clock out, then ask HR to correct the time';
      detail = s.faculty
        ? `${sofar}${nowBlock ? ` · now: ${nowBlock.label || 'a class'} until ${fmtTime(nowBlock.end)}` : nextBlock ? ` · next: ${nextBlock.label || 'a class'} at ${fmtTime(nextBlock.start)}` : blocks.length ? ' · your classes today have ended' : ''}`
        : `${sofar}${s.flex ? ' · flexible time' : ` · shift until ${fmtTime(s.shiftEnd)}`}`;
    } else if (todays?.type === 'leave') {
      title = `On ${leaveName(todays).toLowerCase()} today`;
      detail = 'Nothing to clock today.';
    } else if (remoteToday) {
      title = 'Remote work today';
      detail = 'Clock in to record your hours, or leave it as a full day.';
    } else if (todays) {
      title = 'Done for today';
      detail = `In at ${fmtTime(todays.timeIn)}, out at ${fmtTime(todays.timeOut)}`;
    } else if (!s.workDay) {
      title = s.holiday ? `${s.holiday}: a holiday` : 'A rest day';
      detail = 'Clock in only if you work today.';
    } else if (s.faculty && !blocks.length) {
      title = 'No classes today';
      detail = 'Your teaching load has none today. Clock in if you work today.';
    } else {
      title = 'You are not clocked in';
      const start = d.today.start.time;
      detail = s.flex ? `You are on flexible time. ${LOCATION_NOTICE}` : s.faculty ? `Your first class today is at ${fmtTime(start)}. ${LOCATION_NOTICE}` : `Your shift is ${fmtTime(s.shiftStart)} to ${fmtTime(s.shiftEnd)}. ${LOCATION_NOTICE}`;
      // The due words, then the time: "in 40 minutes · starts 8:00 AM"; once it has begun, the age, then what it
      // counts from: "7 hours · since 8:00 AM" (the detail names the shift or the first class).
      if (start) {
        const gap = toMin(start) - nowMin;
        const span = (m) => (m < 60 ? plural(m, 'minute') : plural(Math.floor(m / 60), 'hour'));
        when = gap > 0 ? `in ${span(gap)}` : gap === 0 ? 'now' : span(-gap);
        whenNote = gap >= 0 ? `starts ${fmtTime(start)}` : `since ${fmtTime(start)}`;
        tone = gap >= 0 ? 'soon' : 'late';
        const [from, to] = s.faculty ? [toMin(blocks[0].start), toMin(blocks.at(-1).end)] : [toMin(s.shiftStart), toMin(s.shiftEnd)];
        fixToday = from != null && to != null && to > from && nowMin >= (from + to) / 2;
        if (fixToday) {
          detail = `${s.faculty ? `Your first class was at ${fmtTime(start)}` : `Your shift began at ${fmtTime(start)}`} and you have no time in. If you were at work, fix today's record: HR adds the time you came in. Clock in only if you start now. ${LOCATION_NOTICE}`;
        }
      }
    }
    const lunchOn = c.recordLunch;
    const outNote = !s.faculty && !s.flex && nowMin < toMin(s.shiftEnd) ? `Before ${fmtTime(s.shiftEnd)} it counts as undertime` : s.faculty && nextBlock ? `Your ${nextBlock.label || 'next class'} at ${fmtTime(nextBlock.start)} would be missed` : 'Ends your day';
    // Clock out before the shift's end (or before a class still to come) asks first: its label ends with "…".
    const outLabel = outNote === 'Ends your day' ? 'Clock out' : 'Clock out…';
    // Fix today's DTR: the missing time entries request, on today's date (Leave & requests).
    const fixHref = `#/me/requests?new=merf&day=${t}`;
    const action = canIn
      ? fixToday
        ? html`<span class="t-pop-wrap t-acts">${btn("Fix today's DTR", { href: fixHref })} <button type="button" class="t-btn second" id="btn-in">Clock in</button></span>`
        : html`<button type="button" class="t-btn" id="btn-in">Clock in</button>`
      : open
        ? lunchOn
          ? popover({
            id: 'clock', end: true, title: open.lunchOut && !open.lunchIn ? `Out for lunch at ${fmtTime(open.lunchOut)}` : `Clocked in at ${fmtTime(open.timeIn)}`,
            button: html`<button type="button" class="t-btn second" data-toggle="clock" aria-haspopup="menu" aria-expanded="false" aria-controls="pop-clock">Lunch or clock out ${raw(iconSvg('chevronDown', 16))}</button>`,
            items: [
              { label: 'Lunch out', detail: `Your break is ${s.breakMinutes} minutes`, attrs: `id="btn-lunchOut" data-clock="lunchOut" ${open.lunchOut || open.lunchIn ? 'disabled aria-disabled="true"' : ''}` },
              { label: 'Lunch in', detail: open.lunchOut ? 'Back from lunch' : 'After you go out for lunch', attrs: `id="btn-lunchIn" data-clock="lunchIn" ${open.lunchIn ? 'disabled aria-disabled="true"' : ''}` },
              { label: outLabel, detail: outNote, attrs: 'id="btn-out" data-clock="out"' },
            ],
          })
          : html`<button type="button" class="t-btn second" id="btn-out" data-clock="out">${outLabel}</button>`
        : '';
    const clockLine = action
      ? line({ fig: html`<span id="clock-now">${nowFig()}</span>`, title, detail, when, whenNote, tone, action })
      : line({ fig: html`<span id="clock-now">${nowFig()}</span>`, title, detail, when, whenNote, tone, href: todays?.type === 'leave' ? '#/me/requests' : '#/me/attendance' });
    // What the last clock press did, as a line (no undo: an employee cannot remove their own time entry).
    const done = open && open.date === t && !(open.lunchOut && !open.lunchIn)
      ? open.lunchIn ? `Back from lunch at ${fmtTime(open.lunchIn)}` : `Clocked in at ${fmtTime(open.timeIn)}${!s.flex && d.today.start.time ? (() => {
        const diff = toMin(d.today.start.time) - toMin(open.timeIn);
        const span = (m) => (m < 60 ? plural(m, 'minute') : m % 60 ? `${hmWords(m)}` : plural(m / 60, 'hour'));
        return diff > 0 ? `, ${span(diff)} before your ${s.faculty ? 'first class' : 'shift'}` : diff < 0 ? `, ${span(-diff)} after your ${s.faculty ? 'first class' : 'shift'} began` : '';
      })() : ''}`
      : open && open.lunchOut && !open.lunchIn ? `Out for lunch at ${fmtTime(open.lunchOut)}` : todays?.timeOut ? `Clocked out at ${fmtTime(todays.timeOut)}` : '';
    const elsewhere = canIn && !remoteToday && s.workDay ? html`<p class="t-note plain"><span>Not working here today? <a class="t-more" href="#/me/requests?new=1">File leave or remote work</a>.</span></p>` : '';

    // ----- Costing you pay: work days with no record -----
    const balances = d.balances;
    const vl = balances.find((b) => b.leaveTypeId === 'vl') || balances[0];
    const sl = balances.find((b) => b.leaveTypeId === 'sl');
    const merfFrom = merfWindowStart(t, hr.settings.payFrequency, hr.settings.merfPeriodsBack ?? 1);
    const costLines = d.noRecord.map((x) => line({
      fig: x.payslip ? `−${money(x.payslip.deducted)}` : '1 day',
      title: `${wdm(x.date)} has no attendance record`,
      detail: x.payslip ? `Counted as an absence without pay on your ${dm(x.payslip.payDate)} payslip. File leave for that day or ask HR to correct it.` : 'It counts as an absence without pay unless you file leave for it or HR corrects it.',
      when: ageWords(x.daysAgo), whenNote: `since ${dm(x.date)}`, tone: 'late', opens: `norec-${x.date}`,
    }));
    const costPanels = d.noRecord.map((x) => panel({
      id: `norec-${x.date}`,
      fig: x.payslip ? `−${money(x.payslip.deducted)}` : '1 day',
      title: `${wdm(x.date)} has no attendance record`,
      why: x.payslip ? `Counted as an absence without pay on your payslip for ${range(x.payslip.periodStart, x.payslip.periodEnd)}.` : 'It will count as an absence without pay when payroll is computed.',
      whyLate: true,
      body: html`${kv([
        [s.faculty ? 'Your classes' : 'Your shift', s.faculty ? 'Your teaching load for that day' : s.flex ? 'Flexible time' : `${fmtTime(s.shiftStart)} to ${fmtTime(s.shiftEnd)}`],
        ['Clock in, clock out', 'None recorded'],
        ['Leave or remote work', 'None filed for that day'],
        x.payslip && ['Deducted', `${money(x.payslip.deducted)}, one day's pay`],
      ])}
        <h3>If you were away</h3>${say(`File leave for that day.${vl ? ` You have ${plural(+vl.remaining.toFixed(3), 'day')} of ${vl.name.toLowerCase()}${sl && sl !== vl ? ` and ${+sl.remaining.toFixed(3)} of ${sl.name.toLowerCase()}` : ''}.` : ''} HR decides it.`)}
        <h3>If you worked and did not clock in or out</h3>${say(x.date >= merfFrom ? 'Ask HR to correct the record: file the missing time entries, when you came in and left; HR checks them and adds the times.' : `Missing time entries can only be filed from ${dm(merfFrom)} on. Ask HR how to correct this day.`)}`,
      foot: html`${btn(`File leave for ${dm(x.date)}`, { href: '#/me/requests?new=1' })}${x.date >= merfFrom ? btn('Ask HR to correct it', { href: '#/me/requests?new=merf', second: true }) : ''}`,
    }));

    // ----- Waiting: applicants to rate (selection board), own requests still pending or returned -----
    const boards = (board?.openings || []).filter((o) => o.status !== 'closed' && o.toDo);
    const rateLines = boards.map((o) => {
      const left = o.closingDate ? daysBetween(t, o.closingDate) : null;
      return line({
        fig: plural(o.toDo, 'applicant'), title: 'Applicants to rate',
        detail: `You are on the selection board for ${o.title}${o.office ? `, ${o.office}` : ''}`,
        when: left != null ? dueWords(left) : '', whenNote: o.closingDate ? `closes ${dm(o.closingDate)}` : '', tone: left != null ? dueTone(left) : '', href: `#/assess/${o.id}`,
      });
    });
    // An age names what it counts from: "3 days · filed 14 December".
    const filedWords = (r) => (r.filedOn && r.filedOn < t ? `filed ${dm(r.filedOn)}` : 'filed today');
    const reqTitle = (r) => `${r.kind === 'merf' ? 'Missing time entries' : typeWords(r.typeName)}, ${r.startDate === r.endDate ? wdm(r.startDate) : range(r.startDate, r.endDate)}`;
    const reqFig = (r) => (r.kind === 'merf' ? '1 day' : plural(r.days ?? 1, 'day'));
    const pendLines = d.pending.map((r) => line({
      fig: reqFig(r), title: reqTitle(r), detail: r.status === 'returned' ? 'Returned to you: correct it and send it again, or withdraw it' : 'With HR, who decides it',
      when: r.status === 'returned' ? 'returned' : ageWords(r.waitingDays || 0), whenNote: r.status === 'returned' ? '' : filedWords(r), tone: r.status === 'returned' ? 'late' : '', opens: `req-${r.id}`,
    }));
    const lr = d.latestRequest;
    const statusWords = { approved: 'approved', rejected: 'rejected', cancelled: 'cancelled', pending: 'waiting', returned: 'returned' };
    const reqPanel = (r) => panel({
      id: `req-${r.id}`, fig: reqFig(r), title: reqTitle(r),
      why: r.status === 'pending' ? `Waiting for HR${r.waitingDays ? ` for ${ageWords(r.waitingDays)}` : ''}, ${filedWords(r)}.` : r.status === 'returned' ? 'Returned to you to correct.' : `${statusWords[r.status] ? statusWords[r.status].replace(/^./, (x) => x.toUpperCase()) : r.status}${r.decidedOn ? ` on ${dm(r.decidedOn)}` : ''}${r.decidedByName ? ` by ${r.decidedByName}` : ''}.`,
      whyLate: r.status === 'returned' || r.status === 'rejected',
      body: html`${kv([['Kind', typeWords(r.typeName)], ['Dates', r.startDate === r.endDate ? wdm(r.startDate) : `${wdm(r.startDate)} to ${wdm(r.endDate)}`], r.days != null && ['Working days', String(r.days)], ['Filed', r.filedOn ? wdm(r.filedOn) : '']])}
        <h3>Its steps</h3>${rows([
          { title: 'Filed', detail: r.filedOn ? dm(r.filedOn) : '', n: 'done', cls: 'done' },
          { title: r.status === 'rejected' ? 'Rejected' : r.status === 'cancelled' ? 'Cancelled' : 'Approved by HR', detail: r.decidedOn ? `${dm(r.decidedOn)}${r.decidedByName ? ` · ${r.decidedByName}` : ''}` : 'HR decides it', n: ['approved', 'rejected', 'cancelled'].includes(r.status) ? 'done' : 'next', cls: ['approved', 'rejected', 'cancelled'].includes(r.status) ? 'done' : 'next' },
        ])}`,
      foot: btn('Open Leave & requests', { href: '#/me/requests' }),
    });

    // ----- The latest payslip -----
    const L = d.latest;
    const B = d.before;
    const diff = L && B ? Math.round((L.netPay - B.netPay) * 100) / 100 : 0;
    const why = L && B && diff < 0 && L.absentDays > B.absentDays ? `: ${plural(L.absentDays - B.absentDays, 'more day')} absent`.replace('1 more day', '1 day') : '';
    const payAge = L ? daysBetween(L.payDate, t) : 0;
    // Paid only once the pay went out (the run's voucher paid through Finance; released === false until then), not
    // because the pay date has passed: "not yet released · pay date 15 December".
    const unreleased = L && payAge >= 0 && L.released === false;
    const payLines = L ? [line({
      fig: money(L.netPay), title: `Payslip for ${range(L.periodStart, L.periodEnd)}`,
      detail: `Net pay${B ? ` · ${diff === 0 ? 'the same as the one before' : `${money(Math.abs(diff))} ${diff < 0 ? 'less' : 'more'} than the one before${why}`}` : ''}`,
      when: unreleased ? 'not yet released' : payAge < 0 ? dueWords(-payAge) : ageWords(payAge),
      whenNote: `${unreleased ? 'pay date' : payAge < 0 ? 'to be paid' : 'paid'} ${dm(L.payDate)}`, href: `#/me/payslips/${L.runId}`,
    })] : [];

    const fix = d.noRecord.length;
    const sum = [fix && `${plural(fix, 'thing')} to fix`, rateLines.length && plural(boards.reduce((a, o) => a + o.toDo, 0), 'applicant') + ' to rate', pendLines.length && `${plural(pendLines.length, 'request')} waiting`].filter(Boolean).join(' · ');

    // ----- The desk -----
    const day = (hhmm) => {
      const [h, m] = hhmm.split(':').map(Number);
      return { day: `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')}`, sub: h < 12 ? 'AM' : 'PM' };
    };
    const yd = d.today.yesterday;
    const ydWords = yd ? `${daysBetween(yd.date, t) === 1 ? 'Yesterday' : `On ${wdm(yd.date)}`} you were in from ${fmtTime(yd.timeIn)}${yd.timeOut ? ` to ${fmtTime(yd.timeOut)}` : ''}` : '';
    const weekdays = (ds) => (ds.join() === '1,2,3,4,5' ? 'Monday to Friday' : ds.join() === '1,2,3,4,5,6' ? 'Monday to Saturday' : ds.map((x) => WEEKDAYS[x]).join(', '));
    const todayBlock = s.faculty
      ? block({ title: 'Your teaching load today', link: { href: '#/me/attendance', label: 'My attendance' } },
        blocks.length ? dates(blocks.map((b) => ({ ...day(b.start), time: true, done: toMin(b.end) <= nowMin, title: b.label || 'Class', detail: `until ${fmtTime(b.end)}${toMin(b.end) <= nowMin ? ' · ended' : toMin(b.start) <= nowMin ? ' · now' : ''}` }))) : say('No classes today.'),
        say(`You are paid by your teaching load: only the class time you miss is charged.${d.today.tomorrow ? ` Next: ${d.today.tomorrow.label || 'a class'}, ${daysBetween(t, d.today.tomorrow.date) === 1 ? 'tomorrow' : wdm(d.today.tomorrow.date)} at ${fmtTime(d.today.tomorrow.start)}.` : ''}`))
      : block({ title: 'Today', link: { href: '#/me/attendance', label: 'My attendance' } },
        s.flex ? say(`You are on flexible time, ${weekdays(s.workDays)}.${ydWords ? ` ${ydWords}.` : ''}`)
          : dates([
            { ...day(s.shiftStart), time: true, title: 'Shift starts', detail: `${emp.department ? `${emp.department} · ` : ''}${weekdays(s.workDays)}` },
            { ...day(s.shiftEnd), time: true, title: 'Shift ends', detail: `${s.breakMinutes ? `A ${s.breakMinutes}-minute break in between` : ''}` },
          ]),
        !s.flex && ydWords ? say(`${ydWords}.`) : '');
    const shown = balances.filter((b) => b.used || b.pending || b.remaining !== b.credits);
    const meters = [vl, sl, ...shown].filter((b, i, a) => b && a.indexOf(b) === i).slice(0, 2);
    const untouched = balances.filter((b) => !meters.includes(b) && b.remaining === b.credits);
    const leaveBlock = block({ title: 'Leave left', link: { href: '#/me/requests?new=1', label: 'File a request' } },
      meters.map((b) => html`${rows([{ title: b.name.replace(/ Leave$/, ''), n: `${+b.remaining.toFixed(3)} of ${+b.credits.toFixed(3)} days`, cls: 'has-meter' }])}${meter(Math.max(0, b.remaining), b.credits, `${+b.remaining.toFixed(3)} of ${+b.credits.toFixed(3)} days of ${typeWords(b.name, true)} left`)}`),
      say([
        s.faculty && L?.chargedToLeaveDays ? `${+L.chargedToLeaveDays.toFixed(3)} of a vacation day went to tardiness and undertime in ${range(L.periodStart, L.periodEnd)}.` : '',
        untouched.length ? `${listWords(untouched.map((b) => `${typeWords(b.name, true)} ${+b.remaining.toFixed(3)} of ${+b.credits.toFixed(3)}`)).replace(/^./, (x) => x.toUpperCase())} ${untouched.length === 1 ? 'is' : 'are'} untouched.` : '',
      ].filter(Boolean).join(' ')));
    const P = d.period;
    const missed = P.lateMinutes + P.undertimeMinutes;
    const periodBlock = block({ title: 'This pay period', total: range(P.start, P.end) },
      // A zero is not a headline figure: none missed (or nothing worked yet) is said in words instead.
      stats([
        { value: P.daysDone, unit: `of ${P.workDays}`, label: 'work days done' },
        s.faculty ? missed && { value: hmWords(missed), label: 'of class time missed' } : P.workedMinutes && { value: hmWords(P.workedMinutes), label: P.lateMinutes ? `worked, ${hmWords(P.lateMinutes)} late` : 'worked, never late' },
      ].filter(Boolean)),
      say([
        s.faculty && !missed ? 'No class time missed so far.' : '',
        !s.faculty && !P.workedMinutes ? 'No hours worked yet this period.' : '',
        L && L.scheduledDays ? `Last period you worked ${L.daysPresent === L.scheduledDays ? `all ${L.scheduledDays} days` : `${L.daysPresent} of ${L.scheduledDays} days`}.` : '',
        `This period ends on ${dm(P.end)}.`,
      ].filter(Boolean).join(' ')));

    // Below: what went to vacation leave in the latest payslip's period (staff; teachers read it under Leave left).
    const sd = d.shortDays;
    const ut = sd.filter((x) => x.undertime);
    const lt = sd.filter((x) => x.late);
    const utMin = ut.reduce((a, x) => a + x.undertime, 0);
    const ltMin = lt.reduce((a, x) => a + x.late, 0);
    const chargedBlock = !s.faculty && L && L.chargedToLeaveDays && sd.length
      ? block({ title: 'Charged to your vacation leave', total: `${hmWords(utMin + ltMin)} in ${range(L.periodStart, L.periodEnd)}`, link: { href: '#/me/attendance', label: 'My attendance' } },
        weight([{ value: utMin }, { value: ltMin }].filter((x) => x.value), `${hmWords(utMin)} left early, ${hmWords(ltMin)} late`),
        rows([
          utMin && { title: html`${key(0)}Left before ${s.flex ? 'the end of the day' : fmtTime(s.shiftEnd)}`, detail: `${plural(ut.length, 'day')}: ${dayList(ut.map((x) => x.date))}`, n: hmWords(utMin) },
          ltMin && { title: html`${key(utMin ? 1 : 0)}Came in late`, detail: `${plural(lt.length, 'day')}: ${dayList(lt.map((x) => x.date))}`, n: hmWords(ltMin) },
        ].filter(Boolean)),
        say(`Together that is ${+L.chargedToLeaveDays.toFixed(3)} of a day, taken from your vacation leave instead of your pay.`))
      : '';

    const head0 = head({ title: `${greeting()}, ${firstName()}`, context: headLine(me || emp) });
    const latestQuiet = !d.pending.length && lr
      ? passedOn(html`<strong>Nothing of yours is waiting for approval.</strong> Your latest request:`, [line({ fig: reqFig(lr), title: reqTitle(lr), detail: `Filed on ${dm(lr.filedOn)}${lr.decidedOn ? ` · ${statusWords[lr.status] || lr.status} on ${dm(lr.decidedOn)}${lr.decidedByName ? ` by ${lr.decidedByName}` : ''}` : ''}`, when: statusWords[lr.status] || lr.status, quiet: true, opens: `req-${lr.id}` })])
      : !lr ? html`<hr class="t-sheet-rule" /><p class="t-sub"><strong>You have filed no requests.</strong> Leave, remote work and missing time entries you file show their approval steps here. <a class="t-more" href="#/me/requests?new=1">File a request</a></p>` : '';

    layers?.();
    clearInterval(timer);
    mount(el, dash(
      head0,
      grid(
        col(
          sheet({ title: 'Your day', sum, amounts: true, id: 'day-h', span: '' },
            group('Now', [clockLine, done ? undoLine(done) : '', elsewhere]),
            group('Costing you pay', costLines, { late: true }),
            group('Waiting', [...rateLines, ...pendLines]),
            group('Latest pay', payLines),
            latestQuiet),
          chargedBlock),
        rail(todayBlock, leaveBlock, periodBlock)),
      costPanels, d.pending.map(reqPanel), lr && !d.pending.length ? reqPanel(lr) : ''));

    // The same clock as the ATLAS home's Today line (account/clock.js): busy while it works.
    // Clock out before the shift's end (or with a class still to come) asks first, naming what it costs.
    // Once the page is drawn again, the focus goes to what the press did (the line under the clock), which is the
    // one announcement: no toast besides (quiet), unless the location could not be read.
    const clock = async (btnEl, action) => {
      if (btnEl.disabled) return;
      if (action === 'out') {
        const n = manilaClock(new Date());
        const at = n.hour * 60 + n.minute;
        const early = !s.faculty && !s.flex && at < toMin(s.shiftEnd) ? toMin(s.shiftEnd) - at : 0;
        const nextClass = s.faculty ? blocks.find((b) => toMin(b.start) > at) : null;
        if (!(await confirmEarlyOut({ endWords: fmtTime(s.shiftEnd), early, nextClass: nextClass && { label: nextClass.label, startWords: fmtTime(nextClass.start) } }))) return;
      }
      if (await clockFromButton(btnEl, action, { quiet: true })) {
        if ((await render()) !== false) focusResult(el);
      }
    };
    el.querySelector('#btn-in')?.addEventListener('click', (e) => clock(e.currentTarget, 'in'));
    el.querySelectorAll('[data-clock]').forEach((b) => b.addEventListener('click', (e) => clock(e.currentTarget, b.dataset.clock)));
    layers = wireLayers(el, { query: q });
    timer = setInterval(() => {
      const f = el.querySelector('#clock-now');
      if (f) f.textContent = nowFig();
    }, 15000);
  }

  mount(el, loadingSheet(`${greeting()}, ${firstName()}`, waitHead));
  await render(query);
  return () => {
    layers?.();
    clearInterval(timer);
  };
}

export async function meAttendanceView(el, _params, query) {
  const emp = await api.get('/api/hris/me/profile');
  const period = currentPeriod(today(), hr.settings.payFrequency);
  const state = { from: query.from || period.start, to: query.to || period.end };

  mount(el, html`
    ${pageHead('My attendance', 'Your daily time records. A missing entry: file a MERF. A wrong one: ask HR.', html`<a class="btn" href="#/me/requests?new=merf">${icon('plus', 16)} File a MERF</a>`)}
    <div class="toolbar">
      <label class="inline">From <input type="date" id="f-from" value="${state.from}" /></label>
      <label class="inline">To <input type="date" id="f-to" value="${state.to}" /></label>
    </div>
    <section class="card">
      <div id="me-dtr"></div>
    </section>`);

  async function load() {
    const rows = attendanceRows(await api.get(`/api/hris/me/time-entries?from=${state.from}&to=${state.to}`), emp);
    mount(el.querySelector('#me-dtr'), html`${summary(rows)}${rows.length
      ? html`<div class="scroll-x"><table class="table">
          <thead><tr><th>Date</th>${timeHeads()}<th class="num">Worked</th><th class="num">Late</th><th class="num">Undertime</th><th class="num">Overtime</th><th>Notes</th></tr></thead>
          <tbody>${rows.map(({ entry: e, calc: c }) => html`<tr>${dayCell(e, c)}${dtrCells(e, c)}<td class="notes">${e.notes}</td></tr>`)}</tbody>
        </table></div>`
      : html`<p class="muted" style="margin-top:12px">No attendance records in this range.</p>`}`);
  }

  ['#f-from', '#f-to'].forEach((s) => el.querySelector(s).addEventListener('change', () => {
    state.from = el.querySelector('#f-from').value;
    state.to = el.querySelector('#f-to').value;
    load();
  }));
  await load();
}

export async function mePayslipsView(el) {
  const payslips = await api.get('/api/hris/me/payslips');
  mount(el, html`
    ${pageHead('My payslips', 'Payslips appear here once payroll for the period is finalized.')}
    <section class="card">
      ${payslips.length
        ? html`<table class="table clickable">
            <thead><tr><th>Pay period</th><th>Pay date</th><th class="num">Gross pay</th><th class="num">Deductions</th><th class="num">Net pay</th></tr></thead>
            <tbody>${payslips.map((p) => html`<tr data-href="#/me/payslips/${p.runId}">
              <td><strong>${p.name || `${fmtDate(p.periodStart)} – ${fmtDate(p.periodEnd)}`}</strong></td><td>${fmtDate(p.payDate)}</td>
              <td class="num">${money(p.grossPay)}</td><td class="num">${money(p.totalDeductions)}</td><td class="num"><strong>${money(p.netPay)}</strong></td>
            </tr>`)}</tbody>
          </table>`
        : html`<p class="muted">No payslips yet.</p>`}
    </section>`);
  clickableRows(el);
}

export async function mePayslipView(el, { runId }) {
  const { run, payslip } = await api.get(`/api/hris/me/payslips/${runId}`);
  mount(el, html`
    <div class="no-print">${pageHead('Payslip', '', html`<button class="btn primary" id="print">${icon('download', 16)} Print / Save as PDF</button>`, ['/me/payslips', 'My payslips'])}</div>
    <div class="payslips">${payslipCard(run, payslip, hr.settings)}</div>`);
  el.querySelector('#print').addEventListener('click', () => window.print());
}

const info = (label, value) => html`<div class="info"><dt>${label}</dt><dd>${value || html`<span class="muted">—</span>`}</dd></div>`;

export async function meProfileView(el) {
  const emp = await api.get('/api/hris/me/profile');
  const sched = scheduleFor(emp, hr.settings);
  mount(el, html`
    <div class="page-head">
      <div class="person big"><span class="avatar">${initials(`${emp.firstName} ${emp.lastName}`)}</span>
        <div><h1>${emp.firstName} ${emp.middleName ? emp.middleName + ' ' : ''}${emp.lastName}</h1>
        <p class="muted">${emp.position || 'Employee'} · ${emp.department || '—'} · ${emp.employeeNo}</p></div></div>
      <div class="actions"><button class="btn" id="hr-change-pw">${icon('key', 16)} Change password</button></div>
    </div>
    <div class="cols">
      <section class="card"><h2>Personal</h2><dl class="info-grid">
        ${info('Birth date', fmtDate(emp.birthDate))}${info('Gender', emp.gender)}${info('Civil status', emp.civilStatus)}
        ${info('Email', emp.email)}${info('Mobile', emp.phone)}${info('Address', emp.address)}
        ${info('Emergency contact', [emp.emergencyContactName, emp.emergencyContactPhone].filter(Boolean).join(' · '))}
      </dl></section>
      <section class="card"><h2>Employment</h2><dl class="info-grid">
        ${info('Campus', emp.campusName)}${info('Date hired', fmtDate(emp.hireDate))}${info('Employment status', emp.employmentStatus)}
        ${info('Department', emp.department)}${info('Position', emp.position)}
        ${info('Schedule', sched.faculty ? `Teaching load: classes on ${sched.loadDays.map((d) => WEEKDAYS[d]).join(', ')} (deductions are proportional to it)` : `${sched.flex ? 'Flexible time' : `${fmtTime(sched.shiftStart)} – ${fmtTime(sched.shiftEnd)}`}, ${sched.workDays.map((d) => WEEKDAYS[d]).join(', ')}`)}
      </dl></section>
      <section class="card"><h2>Government IDs &amp; bank</h2><dl class="info-grid">
        ${info('TIN', emp.tin)}${hr.settings.payrollSystem === 'government' ? info('GSIS BP no.', emp.gsisNo) : info('SSS', emp.sssNo)}${info('PhilHealth', emp.philhealthNo)}${info('Pag-IBIG', emp.pagibigNo)}
        ${info('Bank', emp.bankName)}${info('Account no.', emp.bankAccount)}
      </dl></section>
    </div>
    <p class="muted small">Need to update your details? Contact HR. ${formLink('T-01', { lead: 'Your Personal Data Sheet (for your 201 file):' })}</p>
    <section class="card" id="my-clearance" hidden></section>
    <section class="card" id="wx"></section>
    <section class="card" id="my-papers"></section>
    <section class="card" id="my-awards"></section>`);
  // Coming up (PL-053): only when HR set a rule to tell the employee; shown first.
  el.querySelector('.cols').insertAdjacentHTML('beforebegin', '<section class="card due-coming" id="my-due" hidden></section>');
  el.querySelector('#hr-change-pw').addEventListener('click', () => openChangePassword('/api/hris/auth'));
  await Promise.all([
    workExperienceCard(el.querySelector('#wx'), { base: '/api/hris/me/work-experience', own: true, sheetHref: '/me/profile/sheet' }),
    myAppointmentPapersCard(el.querySelector('#my-papers')),
    myDueDatesCard(el.querySelector('#my-due')),
    myClearanceCard(el.querySelector('#my-clearance')),
    myAwardsCard(el.querySelector('#my-awards')),
  ]);
}

export async function meRequestsView(el, _params, query) {
  const emp = await api.get('/api/hris/me/profile');
  const merfFrom = merfWindowStart(today(), hr.settings.payFrequency, hr.settings.merfPeriodsBack ?? 1);
  const year = new Date().getFullYear();

  async function render() {
    const [requests, balances, recent] = await Promise.all([api.get('/api/hris/me/requests'), api.get(`/api/hris/me/leave-balances?year=${year}`), api.get(`/api/hris/me/time-entries?from=${merfFrom}&to=${today()}`)]);
    // The MERF form starts on the latest earlier day with an entry missing and no MERF waiting for it.
    const waiting = new Set(requests.filter((r) => r.kind === 'merf' && ['pending', 'returned'].includes(r.status)).map((r) => r.date));
    suggestedDay = recent.find((e) => e.type === 'work' && e.timeIn && !(e.remote && !e.timeIn) && e.date < today() && !waiting.has(e.date) && entryFields(hr.settings).some(([k]) => !e[k]))?.date || null;
    mount(el, html`
      ${pageHead('Leave & requests', 'File leave, remote work, or missing time entries (MERF). HR approves it, and what is approved appears in your attendance.', html`<button class="btn primary" id="new-request">${icon('plus', 16)} File a request</button>`)}
      <section class="card">
        <h2>Leave balances ${year}</h2>
        <div class="balance-grid">${balances.map((b) => html`<div class="balance ${b.remaining !== null && b.remaining <= 0 ? 'low' : ''}">
          <span>${b.name}${b.paid ? '' : html` <small class="muted">(unpaid)</small>`}</span>
          <strong>${b.remaining ?? '—'}</strong>
          <small class="muted">${b.credits == null ? 'No set limit' : `of ${b.credits + (b.adjusted || 0)} · ${b.used} used${b.pending ? ` · ${b.pending} pending` : ''}`}</small>
        </div>`)}</div>
      </section>
      <section class="card">
        <h2>Leave &amp; requests</h2>
        ${requests.length
          ? html`<table class="table">
              <thead><tr><th>Request</th><th>Dates</th><th class="num">Days</th><th>Reason</th><th>Status</th><th></th></tr></thead>
              <tbody>${requests.map((r) => {
                const open = r.status === 'pending' || (r.kind === 'merf' && r.status === 'returned');
                return html`<tr>
                <td>${requestCell(r)}${certificateCell(r, `/api/hris/me/requests/${r.id}/attachment`)}</td>
                <td>${dateRange(r)}<small>Filed ${fmtDate(r.filedAt.slice(0, 10))}</small>${waitingCell(r)}</td>
                <td class="num">${r.kind === 'merf' ? '—' : r.days}</td>
                <td class="notes">${r.reason}</td>
                <td>${statusBadge(r)}${r.decidedByName ? html`<small>${r.status === 'returned' ? 'returned' : ''} by ${r.decidedByName}${r.decisionNote ? html`: “${r.decisionNote}”` : ''}</small>` : ''}</td>
                <td class="row-actions">${r.kind === 'merf' && r.status === 'returned' ? html`<button class="link" data-resubmit="${r.id}">Correct and resubmit</button>` : ''}${open && r.kind !== 'remote' ? html`<button class="link" data-attach="${r.id}">${r.kind === 'merf' ? (r.attachment ? 'Replace attachment' : 'Attach a file') : r.attachment ? 'Replace certificate' : 'Attach certificate'}</button>` : ''}${open ? html`<button class="link danger" data-withdraw="${r.id}">Withdraw</button>` : ''}</td>
              </tr>`;
              })}</tbody>
            </table>`
          : html`<p class="muted">You haven't filed any requests yet.</p>`}
      </section>`);

    el.querySelector('#new-request').addEventListener('click', () => openForm(balances));
    el.querySelector('tbody')?.addEventListener('click', async (e) => {
      const cert = e.target.closest('[data-cert-url]');
      if (cert) return viewAttachment(cert.dataset.certUrl).catch((err) => toast(err.message, 'error'));
      if (e.target.dataset.attach) return attachTo(e.target.dataset.attach, requests.find((r) => r.id === e.target.dataset.attach));
      if (e.target.dataset.resubmit) return resubmit(requests.find((r) => r.id === e.target.dataset.resubmit));
      const id = e.target.dataset.withdraw;
      if (!id || !(await confirmDialog('Withdraw this request?', { confirmLabel: 'Withdraw' }))) return;
      await api.post(`/api/hris/me/requests/${id}/cancel`);
      toast('Request withdrawn.');
      render();
    });
  }

  function attachTo(id, req) {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: ACCEPT });
    input.addEventListener('change', async () => {
      if (!input.files[0]) return;
      try {
        await api.put(`/api/hris/me/requests/${id}/attachment`, { attachment: await prepareUpload(input.files[0]) });
        toast(req?.kind === 'merf' ? 'File attached.' : 'Medical certificate attached.');
        render();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    input.click();
  }

  function openForm(balances) {
    // Only the leave types this employee gets (the server sends balances for those).
    const offered = new Set(balances.map((b) => b.leaveTypeId));
    const types = hr.leaveTypes.filter((t) => t.active && offered.has(t.id));
    // Start on the next scheduled work day (on a Friday that is Monday, not a rest day).
    const workDays = scheduleFor(emp, hr.settings).workDays;
    let tomorrow = addDays(today(), 1);
    for (let i = 0; i < 7 && workDays.length && !workDays.includes(new Date(`${tomorrow}T00:00:00`).getDay()); i++) tomorrow = addDays(tomorrow, 1);
    const { form } = modal({
      title: 'File a request',
      submitLabel: 'Submit for approval',
      body: html`<div class="grid two">
        <label class="field span-2"><span>Request</span>
          <select name="what">
            <optgroup label="Leave">${types.map((t) => html`<option value="leave:${t.id}">${t.name}${t.paid ? '' : ' (unpaid)'}</option>`)}</optgroup>
            <optgroup label="Work arrangement"><option value="remote">Remote work (work from home)</option></optgroup>
            <optgroup label="Attendance"><option value="merf" ${startMerf ? 'selected' : ''}>Missing time entries (MERF)</option></optgroup>
          </select>
        </label>
        <label class="field range-only"><span>From</span><input type="date" name="startDate" value="${tomorrow}" required /></label>
        <label class="field range-only"><span>To</span><input type="date" name="endDate" value="${tomorrow}" required /></label>
        <p class="span-2 request-preview muted small range-only"></p>
        ${merfFields()}
        <div class="span-2 form-get-row request-paper"><span data-paper="leave">${formLink('T-10', { lead: 'The paper leave form:' })}</span><span data-paper="remote" hidden>${formLink('T-12', { lead: 'Work-from-home monitoring form:' })}</span><span data-paper="merf" hidden>${formLink('T-11', { lead: 'The paper MERF, for an office that still asks for it:' })}</span></div>
        <label class="field span-2"><span class="reason-label">Reason</span><textarea name="reason" rows="3" maxlength="500" placeholder="Optional, but helps your approver"></textarea></label>
        <label class="field span-2 cert-field"><span class="cert-label">Medical certificate (optional)</span>
          <input type="file" name="certificate" accept="${ACCEPT}" />
          <span class="hint cert-hint">PDF or a photo, up to 5 MB. Photos are resized automatically.</span></label>
      </div>`,
      onSubmit: async (f) => {
        const fd = new FormData(f);
        const what = fd.get('what');
        const file = f.certificate.files[0];
        if (what === 'merf') {
          await api.post('/api/hris/me/requests', { kind: 'merf', date: fd.get('merfDate'), entries: merfEntriesFrom(f), reason: fd.get('reason'), attachment: file ? await prepareUpload(file) : undefined });
          toast('MERF submitted for approval.');
          return render();
        }
        const { required, type } = certificateRule();
        if (required && !file) throw new Error(`${type.name} of more than ${type.certificateAfterDays} day${type.certificateAfterDays === 1 ? '' : 's'} needs a medical certificate. Attach it to continue.`);
        await api.post('/api/hris/me/requests', {
          kind: what === 'remote' ? 'remote' : 'leave',
          leaveTypeId: what.startsWith('leave:') ? what.slice(6) : null,
          startDate: fd.get('startDate'), endDate: fd.get('endDate'), reason: fd.get('reason'),
          attachment: what !== 'remote' && file ? await prepareUpload(file) : undefined,
        });
        toast('Request submitted for approval.');
        render();
      },
    });
    // Whether the chosen leave and dates need a medical certificate.
    const certificateRule = () => {
      const fd = new FormData(form);
      const what = fd.get('what');
      const type = what.startsWith('leave:') && hr.leaveTypes.find((t) => t.id === what.slice(6));
      const start = fd.get('startDate');
      const end = fd.get('endDate');
      const days = start && end && end >= start ? workDates(emp, hr.settings, start, end, hr.settings.holidays).length : 0;
      return { type, leave: Boolean(type), required: Boolean(type) && needsCertificate(type, days) };
    };
    const preview = () => {
      const rule = certificateRule();
      const field = form.querySelector('.cert-field');
      const merf = form.what.value === 'merf';
      // A MERF: one day and its entries, a reason (required) and an optional attachment.
      form.querySelectorAll('.range-only').forEach((x) => (x.hidden = merf));
      form.querySelectorAll('.range-only input').forEach((x) => (x.disabled = merf));
      form.querySelectorAll('.merf-only').forEach((x) => (x.hidden = !merf));
      form.merfDate.disabled = !merf;
      form.reason.required = merf;
      form.reason.placeholder = merf ? 'Why the entries are missing (required)' : 'Optional, but helps your approver';
      form.querySelector('.reason-label').textContent = merf ? 'Reason (required)' : 'Reason';
      field.hidden = !rule.leave && !merf;
      // The paper form for it: the leave application, the work-from-home monitoring form, or the MERF.
      form.querySelectorAll('[data-paper]').forEach((x) => (x.hidden = x.dataset.paper !== (merf ? 'merf' : rule.leave ? 'leave' : 'remote')));
      if (merf) {
        form.querySelector('.cert-label').textContent = 'Attachment (optional)';
        form.querySelector('.cert-hint').textContent = 'A logbook page, an office order or a note from your head: PDF or a photo, up to 5 MB.';
        return;
      }
      field.classList.toggle('required', rule.required);
      form.querySelector('.cert-label').textContent = rule.required ? 'Medical certificate (required)' : 'Medical certificate (optional)';
      form.querySelector('.cert-hint').textContent = rule.required
        ? `Required: ${rule.type.name} longer than ${rule.type.certificateAfterDays} day${rule.type.certificateAfterDays === 1 ? '' : 's'}. PDF or a photo, up to 5 MB.`
        : `${rule.type?.certificateAfterDays != null ? `Required for ${rule.type.name} longer than ${rule.type.certificateAfterDays} day${rule.type.certificateAfterDays === 1 ? '' : 's'}. ` : ''}PDF or a photo, up to 5 MB.`;
      const fd = new FormData(form);
      const start = fd.get('startDate');
      const end = fd.get('endDate');
      const out = form.querySelector('.request-preview');
      if (!start || !end || end < start) return (out.textContent = 'Pick a valid date range.');
      const days = workDates(emp, hr.settings, start, end, hr.settings.holidays).length;
      const what = fd.get('what');
      const bal = what.startsWith('leave:') && balances.find((b) => b.leaveTypeId === what.slice(6));
      out.textContent = `${days} work day${days === 1 ? '' : 's'} (rest days and holidays are not counted)` + (bal && bal.remaining !== null ? ` · ${bal.remaining} day(s) of ${bal.name} left` : '');
    };
    form.addEventListener('input', preview);
    form.addEventListener('change', (e) => {
      if (e.target.name === 'startDate' && form.endDate.value < e.target.value) form.endDate.value = e.target.value;
      if (e.target.name === 'merfDate') showDay(form);
      if (e.target.dataset.entry) form.querySelector(`[name=time-${e.target.dataset.entry}]`).required = e.target.checked;
      preview();
    });
    preview();
    showDay(form);
  }

  // ----- MERF: the day, its missing entries and their times -----
  let startMerf = false;
  let suggestedDay = null;
  function merfFields(req = null) {
    return html`<label class="field merf-only"><span>Day with missing entries</span><input type="date" name="merfDate" value="${req?.date || suggestedDay || addDays(today(), -1)}" min="${merfFrom}" max="${today()}" ${req ? 'disabled' : ''} required /></label>
      <p class="merf-only span-2 muted small merf-day" aria-live="polite"></p>
      <fieldset class="merf-only span-2 merf-entries"><legend>Missing entries: tick each, give its time</legend>
        ${entryFields(hr.settings).map(([k, label, form48]) => html`<div class="merf-entry">
          <label class="check"><input type="checkbox" data-entry="${k}" ${req?.missing?.includes(k) ? 'checked' : ''} /> <span>${label} <small class="muted">(${form48})</small></span></label>
          <input type="time" name="time-${k}" aria-label="${label} time" value="${req?.entries?.[k] || ''}" ${req?.missing?.includes(k) ? 'required' : ''} />
        </div>`)}
      </fieldset>
      <p class="merf-only span-2 hint">For ${fmtDate(merfFrom)} onward, and not for a day already paid. Filing here is what counts: HR approves it in ATLAS, and the times go into your DTR. The paper form is only for an office that still asks for it.</p>`;
  }
  const merfEntriesFrom = (f) => Object.fromEntries(entryFields(hr.settings).map(([k]) => [k, f.querySelector(`[data-entry=${k}]`).checked ? f[`time-${k}`].value : '']).filter(([, v]) => v));
  // What the DTR has on the day picked: those entries cannot be asked for (ask HR to correct a wrong one).
  async function showDay(f, keep = []) {
    const out = f.querySelector('.merf-day');
    const date = f.merfDate.value;
    if (!out || !date) return;
    const [e] = await api.get(`/api/hris/me/time-entries?from=${date}&to=${date}`).catch(() => []);
    const fields = entryFields(hr.settings);
    out.textContent = !e ? 'Your DTR has no record on that day.' : e.type === 'leave' ? 'That day is recorded as leave in your DTR.'
      : `Your DTR on that day: ${fields.map(([k, label]) => `${label} ${e[k] ? fmtTime(e[k]) : 'missing'}`).join(' · ')}.`;
    for (const [k] of fields) {
      const box = f.querySelector(`[data-entry=${k}]`);
      const has = Boolean(e?.[k]) && !keep.includes(k);
      box.disabled = has;
      if (has) box.checked = false;
      f[`time-${k}`].disabled = has;
    }
  }
  // A returned MERF: correct the entries, times or reason, and send it again.
  function resubmit(req) {
    const { form } = modal({
      title: `Correct ${merfLabel(req.no)}`,
      submitLabel: 'Resubmit for approval',
      body: html`<p><strong>${fmtDate(req.date)}</strong></p>
        ${req.decisionNote ? html`<div class="notice"><p><strong>${req.decidedByName || 'HR'} returned it:</strong> “${req.decisionNote}”</p></div>` : ''}
        <div class="grid two">${merfFields(req)}
        <label class="field span-2"><span>Reason (required)</span><textarea name="reason" rows="3" maxlength="${MERF_REASON_MAX}" required>${req.reason}</textarea></label></div>`,
      onSubmit: async (f) => {
        await api.post(`/api/hris/me/requests/${req.id}/resubmit`, { entries: merfEntriesFrom(f), reason: new FormData(f).get('reason') });
        toast('MERF resubmitted for approval.');
        render();
      },
    });
    form.querySelectorAll('.merf-only').forEach((x) => (x.hidden = false));
    form.addEventListener('change', (e) => {
      if (e.target.dataset.entry) form.querySelector(`[name=time-${e.target.dataset.entry}]`).required = e.target.checked;
    });
    showDay(form, req.missing);
  }

  await render();
  if (query.new) {
    history.replaceState(null, '', '#/me/requests');
    startMerf = query.new === 'merf';
    // My day's "Fix today's DTR" opens the form on today (?day=): a day the form allows, or its own suggestion.
    if (startMerf && /^\d{4}-\d{2}-\d{2}$/.test(query.day || '') && query.day >= merfFrom && query.day <= today()) suggestedDay = query.day;
    el.querySelector('#new-request').click();
    startMerf = false;
  }
}

// Signed in, but no employee record is linked to this account (yet).
export async function notLinkedView(el) {
  mount(el, html`
    ${pageHead('Welcome to People', ctx.info.campusName ? `${ctx.info.campusName}` : '')}
    <section class="card empty">${icon('user', 40)}
      <h2>Your account is not linked to an employee record yet</h2>
      <p>Self-service (time clock, attendance, leave requests and payslips) opens once HR links your sign-in to your employee record.</p>
      ${can('employees.edit') ? html`<p><a class="btn primary" href="#/employees">Go to Employees</a></p>` : html`<p class="muted">Ask the HR office to link it. They can do it from your record under Employees → Sign-in account.</p>`}
    </section>`);
}

// Payroll dashboard, the day sheet for payroll staff (People → #/dashboard when the account prepares payroll
// and does not run HR): the pesos that are stuck, by run and remittance, with their age; what HR still owes
// for the open period; the deadlines, the latest payroll and what to check in it; payrolls this year.
// Every action stays on the payroll run's own screen (Finalize, the Finance tab, Remittances).
import { api } from '../../api.js';
import { ctx } from '../../shell.js';
import { html, mount, money, fmtMinutes } from '../../ui.js';
import { can } from '../state.js';
import { dash, head, grid, col, rail, sheet, group, line, empty, passedOn, note, block, val, say, rows, dates, bars, fold, btn, kv, panel, wireLayers, loadingSheet, failedSheet, plural, ageWords, dueWords, dueTone, daysBetween } from '../../dash.js';
import { dm, wdm, range, dayList, listWords, greeting, firstName, asOfWords, failedWords } from './day-words.js';

// The payroll desk: prepares payroll and does not run HR (approve leave, edit records). Administrators and HR
// keep the HR dashboard.
export const isPayrollDesk = () => can('payroll.edit') && !can('leave.approve') && !can('employees.edit');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const bonus = (r) => r.kind && r.kind !== 'regular';
export const runTitle = (r) => (bonus(r) ? r.name : range(r.periodStart, r.periodEnd));
const flip = (n) => (n.includes(', ') ? n.split(', ').reverse().join(' ') : n);
const pct = (a, b) => (b ? Math.round(((a - b) / b) * 1000) / 10 : 0);

// Where a run stands in words (the bar list and the side sheet).
function standing(r) {
  if (r.status === 'draft') return html`draft, <span class="t-flag">not finalized</span>`;
  if (!r.steps?.ors) return 'finalized';
  if (r.steps.paid?.done) return r.steps.remitted?.done ? 'paid and remitted' : 'paid';
  if (r.steps.voucher?.done) return 'voucher with Finance';
  if (r.steps.ors.done) return 'obligation request with Finance';
  return 'finalized, not with Finance';
}

function runPanel(r, d) {
  const draft = r.status === 'draft';
  const remit = d.remit.find((x) => x.runId === r.id);
  const checks = r.checks || (d.latest?.id === r.id ? d.latest.checks : null);
  const s = r.steps;
  const steps = [
    ['Computed', true, 'From the attendance records and the pay rules'],
    ['Finalized', s.finalized.done, s.finalized.done ? `${s.finalized.at ? dm(s.finalized.at) : ''}${s.finalized.by ? ` by ${s.finalized.by}` : ''}` : `Yours: check the notice and the ${plural(r.totals?.employees ?? 0, 'payslip')}`],
    s.ors && ['Obligation request', s.ors.done, s.ors.done ? `${s.ors.no || 'Prepared'} · ${s.ors.status}` : "You prepare it on the run's Finance tab"],
    s.voucher && ['Voucher', s.voucher.done, s.voucher.done ? `${s.voucher.no || 'Prepared'} · ${s.voucher.status}` : 'Once the budget office has obligated the request'],
    s.paid && ['Paid', s.paid.done, 'Finance pays it from the voucher'],
    s.remitted && remit && ['Remitted', s.remitted.done, `${listWords(remit.agencies.map((g) => g.agency))}, once the payroll is paid · due ${dm(remit.due)}`],
  ].filter(Boolean);
  const nextIdx = steps.findIndex(([, done]) => !done);
  // Nobody is paid from a draft, or from a run not yet sent to Finance: either is late once its pay date has come
  // (the line's own rule and words: payDate in payrollDashboardView).
  const unsent = !draft && s.ors && !s.ors.done;
  const left = daysBetween(d.date, r.payDate);
  const late = (draft || unsent) && left <= 0;
  const after = left < 0 ? `${plural(-left, 'day')} after its pay date, ${dm(r.payDate)}` : `on its pay date, today`;
  const why = draft
    ? late ? `Still a draft ${after}.` : `A draft, to be paid on ${dm(r.payDate)}, ${dueWords(left)}.`
    : unsent
      ? late ? `Still not sent to Finance ${after}.` : `Not yet sent to Finance; to be paid on ${dm(r.payDate)}, ${dueWords(left)}.`
      : `Finalized; ${standing(r)}.`;
  const context = draft ? 'Nobody is paid from a draft. Finance cannot start until you finalize it.' : unsent ? `Finalized${r.finalizedAt ? ` on ${dm(r.finalizedAt)}` : ''}. Finance starts once you prepare the obligation request. The contributions and taxes are remitted after the payroll is paid.` : '';
  const missing = checks ? [
    checks.noBankAccount.length ? html`${plural(checks.noBankAccount.length, 'employee has', 'employees have')} no bank account on record and cannot be credited by bank transfer: ${checks.noBankAccount.map((x) => flip(x.name)).join(', ')}.` : '',
    checks.held.length ? html`${checks.held.map((x) => `${flip(x.name)}'s ${x.deduction.toLowerCase()} (${money(x.amount)})`).join('; ')} ${checks.held.length === 1 ? 'was' : 'were'} held back to keep net pay above the floor.` : '',
    checks.nothingDue ? html`${plural(checks.nothingDue, 'employee gets', 'employees get')} nothing in this run (see the run's notes).` : '',
    checks.unapprovedOvertimeMinutes ? html`${fmtMinutes(checks.unapprovedOvertimeMinutes)} of overtime is not approved, so it is not paid.` : '',
  ].filter(Boolean) : [];
  const body = html`
    ${kv([
      ['Net pay', money(r.totals?.netPay)],
      ['Gross pay', money(r.totals?.grossPay)],
      ['Employees', String(r.totals?.employees ?? 0)],
      ['Pay date', wdm(r.payDate)],
      !bonus(r) && ['Period', range(r.periodStart, r.periodEnd)],
    ])}
    <h3>Where it stands</h3>
    ${rows(steps.map(([title, done, detail], i) => ({ title, detail, n: done ? 'done' : i === nextIdx ? 'next' : 'then', cls: done ? 'done' : i === nextIdx ? 'next' : '' })))}
    ${remit ? html`<h3>To remit from it</h3>${rows(remit.agencies.map((g) => ({ title: g.agency, n: money(g.total) })))}${say(remit.daysLeft < 0 ? `${plural(-remit.daysLeft, 'day')} past its due date, ${dm(remit.due)}.` : remit.daysLeft === 0 ? `Due today, ${dm(remit.due)}.` : `Due on ${dm(remit.due)}, ${dueWords(remit.daysLeft)}.`, remit.daysLeft <= 0 ? 'late' : '')}` : ''}
    ${missing.length ? html`<h3>What to check</h3>${missing.map((m) => say(m))}` : ''}`;
  const edit = can('payroll.edit');
  const action = draft ? 'Check and finalize' : s.ors && !s.ors.done ? 'Prepare the obligation request' : 'Open the run';
  return panel({
    id: `run-${r.id}`,
    fig: money(r.totals?.netPay),
    title: bonus(r) ? r.name : `Payroll for ${range(r.periodStart, r.periodEnd)}`,
    why, whyLate: late, context, body,
    foot: html`${btn(edit ? action : 'Open the run', { href: `#/payroll/${r.id}`, second: !edit })}${btn('Close', { second: true, attrs: 'data-close' })}`,
  });
}

// A remittance's own side sheet: its pesos by agency, its due date, and the run it comes from.
const remitTitle = (x) => (x.name
  ? `${x.name} ${x.agencies.length === 1 && x.agencies[0].agency === 'BIR' ? 'tax' : 'contributions and taxes'} to remit`
  : `${MONTHS[Number(x.periodEnd.slice(5, 7)) - 1]} contributions and taxes to remit`);
function remitPanel(x, r) {
  const late = dueTone(x.daysLeft) === 'late';
  return panel({
    id: `remit-${x.runId}`,
    fig: money(x.total),
    title: remitTitle(x),
    why: x.daysLeft < 0 ? `${plural(-x.daysLeft, 'day')} past its due date, ${dm(x.due)}.` : x.daysLeft === 0 ? `Due today, ${dm(x.due)}.` : `Due on ${dm(x.due)}, ${dueWords(x.daysLeft)}.`,
    whyLate: late,
    context: x.paid ? 'The payroll is paid, so it can be remitted now.' : 'It is remitted once the payroll is paid: the run goes through Finance first.',
    body: html`
      <h3>To remit</h3>
      ${rows(x.agencies.map((g) => ({ title: g.agency, n: money(g.total) })))}
      <h3>From the payroll</h3>
      ${kv([
        ['Run', r ? runTitle(r) : x.name || range(x.periodStart, x.periodEnd)],
        r && ['Net pay', money(r.totals?.netPay)],
        r && ['Where it stands', standing(r)],
      ])}
      ${say("The lists by agency are on the run's Remittances tab.")}`,
    foot: html`${btn('Open the run', { href: r ? `#/payroll/${r.id}` : '#/payroll' })}${btn('Close', { second: true, attrs: 'data-close' })}`,
  });
}

export async function payrollDashboardView(el, _params, query) {
  const title = `${greeting()}, ${firstName()}`;
  // The line under the greeting, the same while the page reads, when it cannot be read and once it is read: all of
  // it from what the browser knows. How often the school pays is the server's, so it heads Deadlines instead.
  const context = ['Payroll', ctx.info?.campusName, asOfWords()].filter(Boolean).join(' · ');
  mount(el, loadingSheet(title, { context }));
  let d;
  try {
    d = await api.get('/api/hris/payroll/dashboard');
  } catch (err) {
    if (err?.status === 401) throw err; // signed out: the app frame asks to sign in again
    mount(el, failedSheet(title, failedWords(err), { context }));
    return () => {};
  }
  const today = d.date;
  const late = [];
  const waiting = [];
  const panelRuns = new Map();
  // A run nobody is paid from yet (a draft, or finalized but not sent to Finance) is due on its pay date: the
  // dashboards' one rule (dueTone): late from the pay date on, soon within 7 days. Under "Late" the age is
  // "32 days" with "pay date 15 November" under it.
  const payDate = (r) => {
    const left = daysBetween(today, r.payDate);
    return { late: left <= 0, when: left < 0 ? ageWords(-left) : dueWords(left), whenNote: `pay date ${dm(r.payDate)}`, tone: dueTone(left) };
  };
  for (const r of d.drafts) {
    panelRuns.set(r.id, r);
    const due = payDate(r);
    const l = line({
      fig: money(r.totals.netPay), title: `${runTitle(r)}${due.late ? ', still a draft' : ' to finalize'}`,
      detail: `${plural(r.totals.employees, 'employee')}, net · check its notice, then finalize it`,
      when: due.when, whenNote: due.whenNote, tone: due.tone, opens: `run-${r.id}`,
    });
    (due.late ? late : waiting).push(l);
  }
  const remitPanels = [];
  for (const x of d.remit.filter((g) => g.daysLeft <= 7)) {
    const r = d.runs.find((y) => y.id === x.runId);
    remitPanels.push(remitPanel(x, r));
    const l = line({
      fig: money(x.total),
      title: remitTitle(x),
      detail: `${x.name ? `To ${listWords(x.agencies.map((g) => g.agency))}` : `From ${range(x.periodStart, x.periodEnd)}`}${x.paid ? '' : ', once the run has gone through Finance'}`,
      when: x.daysLeft < 0 ? ageWords(-x.daysLeft) : dueWords(x.daysLeft), whenNote: `due ${dm(x.due)}`, tone: dueTone(x.daysLeft),
      opens: `remit-${x.runId}`,
    });
    (x.daysLeft <= 0 ? late : waiting).push(l);
  }
  for (const r of d.notSent) {
    panelRuns.set(r.id, panelRuns.get(r.id) || r);
    const due = payDate(r);
    (due.late ? late : waiting).push(line({
      fig: money(r.totals.netPay), title: `${bonus(r) ? r.name : `${runTitle(r)} payroll`}${due.late ? ', not sent to Finance' : ' to send to Finance'}`,
      detail: `Finalized${r.finalizedAt ? ` on ${dm(r.finalizedAt)}` : ''} · next: prepare the obligation request`,
      when: due.when, whenNote: due.whenNote, tone: due.tone, opens: `run-${r.id}`,
    }));
  }
  if (d.latest && !panelRuns.has(d.latest.id)) panelRuns.set(d.latest.id, d.latest);
  for (const [id, r] of panelRuns) if (!r.checks && d.latest?.id === id) panelRuns.set(id, { ...r, checks: d.latest.checks });

  // The open period: what HR still owes before it can be computed (not payroll's work, but payroll must know).
  const p = d.period;
  // "Paulo Sison and Ramon Esguerra, 16 December": the people with no record, grouped by day.
  const peopleOn = (list) => {
    const by = new Map();
    for (const x of list) by.set(x.date, [...(by.get(x.date) || []), x.name]);
    return [...by].sort(([a], [b]) => a.localeCompare(b)).map(([day, ns]) => `${listWords(ns)}, ${dm(day)}`).join(' · ');
  };
  // Each with HR (said in the detail), aged from the oldest: "3 days · filed 14 December", "2 days · since 15 December".
  const oldest = (dates) => dates.filter(Boolean).sort()[0] || '';
  const aged = (from, word) => (from ? { when: ageWords(daysBetween(from, today)), whenNote: `${word} ${dm(from)}` } : {});
  const firstFiled = oldest(p.pendingRequests.map((x) => x.filedOn));
  const firstMissing = oldest(p.noRecord.map((x) => x.date));
  const hrLines = [
    p.pendingRequests.length ? line({ fig: plural(p.pendingRequests.length, 'request'), title: 'Leave inside the period, not decided', detail: `With HR · ${p.pendingRequests.map((x) => `${x.name}, ${range(x.startDate, x.endDate)}`).join(' · ')}`, ...(firstFiled && firstFiled >= today ? { when: 'today', whenNote: 'filed today' } : aged(firstFiled, 'filed')), quiet: true, href: can('leave.manage') ? '#/leave' : '#/dtr' }) : '',
    p.noRecord.length ? line({ fig: plural(p.noRecord.length, 'day'), title: 'Scheduled days with no record', detail: `With HR · ${peopleOn(p.noRecord)} · unpaid unless corrected`, ...aged(firstMissing, 'since'), quiet: true, href: `#/dtr?from=${p.start}&to=${today}` }) : '',
    p.openEntries ? line({ fig: plural(p.openEntries, 'day'), title: 'Days still clocked in, with no clock out', detail: 'With HR · counted once the time out is recorded', ...aged(p.openSince, 'since'), quiet: true, href: `#/dtr?from=${p.start}&to=${today}` }) : '',
  ].filter(Boolean);
  const open = p.run ? html`<strong>The run for ${range(p.start, p.end)} is ${p.run.status === 'draft' ? 'a draft' : 'finalized'}.</strong>` : html`<strong>${range(p.start, p.end)} is still open, work day ${p.workDayNo} of ${p.workDays}.</strong>`;
  const hrLead = !p.run ? 'Before you compute it, HR has:' : p.run.status === 'draft' ? 'Before you finalize it, HR has:' : 'HR still has:';

  const items = late.length + waiting.length;
  const runsN = new Set([...d.drafts, ...d.notSent].map((r) => r.id)).size;
  const remitN = d.remit.filter((g) => g.daysLeft <= 7).length;
  const sum = [[runsN && plural(runsN, 'payroll'), remitN && plural(remitN, 'remittance')].filter(Boolean).join(' and '), late.length ? `${late.length} late` : ''].filter(Boolean).join(' · ');

  // Rail: deadlines, the latest payroll, what to check in it, what to remit.
  const nextRemit = d.remit.find((g) => g.daysLeft >= 0);
  // A date in words, gold within 7 days and red when due today (dueTone), as on every dashboard.
  const dueSpan = (left) => {
    const tone = dueTone(left);
    return tone ? html`<span class="${tone === 'late' ? 't-flag' : 't-soon'}">${dueWords(left)}</span>` : dueWords(left);
  };
  const hol = p.holidays;
  // How often the school pays heads the deadlines (the server's setting; the line under the greeting is the browser's).
  const freq = d.payFrequency === 'monthly' ? 'paid once a month' : 'paid twice a month';
  // "All N": every run on the Payroll list, drafts, finalized and void.
  const allRuns = { href: '#/payroll', label: html`All ${d.runCount ?? d.runs.length}<span class="sr-only"> payroll runs</span>` };
  const deadlines = block({ title: 'Deadlines', total: freq, link: allRuns },
    dates([
      { date: p.end, title: 'Period ends', detail: html`${range(p.start, p.end)} · ${dueSpan(daysBetween(today, p.end))} · compute once it has ended` },
      nextRemit && { date: nextRemit.due, title: `Remit for ${nextRemit.name || range(nextRemit.periodStart, nextRemit.periodEnd)}`, detail: html`${money(nextRemit.total)} · ${dueSpan(nextRemit.daysLeft)}` },
    ].filter(Boolean)),
    hol.length ? say(`${dayList(hol.map((h) => h.date))} ${hol.length === 1 ? 'is a holiday' : 'are holidays'} on HR's list (${hol.map((h) => h.name).join(', ')}).`) : '');
  const L = d.latest;
  const P = d.previous;
  const change = L && P ? pct(L.totals.netPay, P.totals.netPay) : null;
  const absentMore = L && P ? Math.round((L.checks.absentDays - P.checks.absentDays) * 100) / 100 : 0;
  const c = L?.checks;
  // Deductions held back come first: each is a sum someone still owes (the run's side sheet lists them too).
  const checkRows = c ? [
    ...c.held.map((h) => ({ title: `Deduction held back for ${flip(h.name)}`, detail: `${h.deduction}${h.reason ? `: ${h.reason.replace(/^./, (x) => x.toLowerCase())}` : ''}`, n: money(h.amount), href: `#/payroll/${L.id}` })),
    c.absentDays && { title: 'Absences without pay', detail: plural(c.absentEmployees, 'employee'), n: plural(c.absentDays, 'day'), href: `#/payroll/${L.id}` },
    c.unapprovedOvertimeMinutes && { title: 'Overtime worked, not approved', detail: `${plural(c.overtimeEmployees, 'employee')} · not paid until HR approves`, n: fmtMinutes(c.unapprovedOvertimeMinutes), href: `#/payroll/${L.id}` },
    c.noBankAccount.length && { title: 'No bank account on record', detail: [...new Set(c.noBankAccount.map((x) => x.appointment || 'No appointment'))].join(', '), n: plural(c.noBankAccount.length, 'employee'), href: `#/payroll/${L.id}` },
    c.chargedToLeave.days && { title: 'Charged to vacation leave', detail: `Tardiness and undertime of ${plural(c.chargedToLeave.employees, 'employee')}`, n: plural(c.chargedToLeave.days, 'day'), href: `#/payroll/${L.id}` },
  ].filter(Boolean) : [];
  // What to check in the latest payroll: folded under it (rarely needed every day; keeps the page short).
  const checkFold = checkRows.length ? fold({ label: 'To check in it', n: plural(checkRows.length, 'thing') }, rows(checkRows)) : '';
  const latestBlock = L ? block({ title: 'Latest payroll', total: runTitle(L), link: { href: `#/payroll/${L.id}`, label: 'Open the run' } },
    val(money(L.totals.netPay), `net, ${plural(L.totals.employees, 'employee')}`),
    say(`${P ? `${change === 0 ? 'The same as' : `${change < 0 ? 'Down' : 'Up'} ${Math.abs(change)}% from`} ${runTitle(P)} (${money(P.totals.netPay)})${absentMore ? `: ${plural(Math.abs(absentMore), 'more day')} absent`.replace('more day', absentMore > 0 ? 'more day' : 'fewer day') : ''}. ` : ''}Gross ${money(L.totals.grossPay)}, deductions ${money(L.totals.totalDeductions)}.`),
    checkFold) : '';
  const remitBlock = d.remit.length ? block({ title: 'To remit', link: L ? { href: `#/payroll/${L.id}`, label: 'Remittance lists' } : null },
    ...d.remit.map((g) => fold({ label: g.name || range(g.periodStart, g.periodEnd), detail: html`<span class="${g.daysLeft <= 0 ? 't-flag' : ''}">${g.daysLeft < 0 ? `${plural(-g.daysLeft, 'day')} late` : g.daysLeft === 0 ? 'due today' : `due ${dm(g.due)}`}</span>`, n: money(g.total) },
      rows(g.agencies.map((a) => ({ title: a.agency, n: money(a.total) })))))) : '';

  const year = today.slice(0, 4);
  const thisYear = d.runs.filter((r) => r.payDate.startsWith(year)).sort((a, b) => b.payDate.localeCompare(a.payDate));
  const draftsTotal = d.drafts.filter((r) => r.payDate.startsWith(year)).reduce((a, r) => a + r.totals.netPay, 0);
  const yearBlock = thisYear.length ? block({ title: 'Payrolls this year', total: 'net pay', link: allRuns, span: '' },
    bars(thisYear.slice(0, 8).map((r) => ({ label: bonus(r) ? r.name.replace(/ \d{4}$/, '') : runTitle(r), detail: html`· ${standing(r)}`, value: r.totals.netPay, shown: money(r.totals.netPay), href: `#/payroll/${r.id}` }))),
    say(`${money(d.ytd.finalized)} finalized so far in ${year}${draftsTotal ? `; the ${d.drafts.length === 1 ? 'draft' : 'drafts'} would add ${money(draftsTotal)}` : ''}.`)) : '';

  mount(el, dash(
    head({ title, context }),
    grid(
      col(
        sheet({ title: 'Waiting for you', sum, amounts: true, wide: true, span: '' },
          group('Late', late, { late: true }),
          group(late.length ? 'Waiting' : '', waiting),
          items ? '' : empty('Nothing waits for you.', ` The next deadline is the end of the period, ${range(p.start, p.end)}, on ${dm(p.end)}.`),
          hrLines.length ? passedOn(html`${open} ${hrLead}`, hrLines) : html`<hr class="t-sheet-rule" />${note(html`<span>${open} Nothing from HR is outstanding for it so far.</span>`, { late: false })}`),
        yearBlock),
      rail(deadlines, latestBlock, remitBlock)),
    [...panelRuns.values()].map((r) => runPanel(r, d)), remitPanels));
  const layers = wireLayers(el, { query });
  return () => layers();
}

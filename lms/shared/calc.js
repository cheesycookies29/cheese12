// Time and payroll calculations, from the Lancaster ERP's HR & Payroll module.
// Shared by the server (payroll runs) and the browser (DTR display), so this file
// must stay free of Node/DOM APIs.

// Government rates as of 2025. Editable in HRIS → Payroll setup, so a new circular
// does not need a code change.
export const DEFAULT_RATES = {
  // SSS 2025 schedule: 15% of the Monthly Salary Credit (EE 5%, ER 10%), MSC 5,000 to 35,000 in 500 steps.
  sss: { eeRate: 0.05, erRate: 0.1, minMsc: 5000, maxMsc: 35000, mscStep: 500, ecLow: 10, ecHigh: 30, ecThreshold: 15000 },
  // PhilHealth 2024-2025: 5% of monthly basic salary (floor 10,000, ceiling 100,000), split equally.
  philhealth: { rate: 0.05, floor: 10000, ceiling: 100000 },
  // Pag-IBIG (HDMF) from Feb 2024: fund salary capped at 10,000; EE 1% up to 1,500 then 2%; ER 2%.
  pagibig: { eeRate: 0.02, eeLowRate: 0.01, lowThreshold: 1500, erRate: 0.02, maxFundSalary: 10000 },
  // BIR withholding tax tables (TRAIN law, effective Jan 1, 2023): tax = base + (income - over) x rate.
  tax: {
    'semi-monthly': [
      { over: 0, base: 0, rate: 0 },
      { over: 10417, base: 0, rate: 0.15 },
      { over: 16667, base: 937.5, rate: 0.2 },
      { over: 33333, base: 4270.7, rate: 0.25 },
      { over: 83333, base: 16770.7, rate: 0.3 },
      { over: 333333, base: 91770.7, rate: 0.35 },
    ],
    monthly: [
      { over: 0, base: 0, rate: 0 },
      { over: 20833, base: 0, rate: 0.15 },
      { over: 33333, base: 1875, rate: 0.2 },
      { over: 66667, base: 8541.8, rate: 0.25 },
      { over: 166667, base: 33541.8, rate: 0.3 },
      { over: 666667, base: 183541.8, rate: 0.35 },
    ],
  },
};

// HRIS defaults (db.data.hrSettings). The employer on payslips is the school (its name
// comes from the school settings); address and TIN are set under HRIS settings.
export const DEFAULT_SETTINGS = {
  employerAddress: '',
  employerTin: '',
  payFrequency: 'semi-monthly', // 'semi-monthly' | 'monthly'
  workDaysPerYear: 261, // 5 days x 52 weeks + 1 (use 313 for a 6-day week)
  gracePeriodMinutes: 0,
  minimumOvertimeMinutes: 30, // shorter overtime on regular days is ignored
  overtimeMultiplier: 1.25,
  restDayMultiplier: 1.3,
  schedule: { shiftStart: '08:00', shiftEnd: '17:00', breakMinutes: 60, workDays: [1, 2, 3, 4, 5] },
  contributions: { sss: true, philhealth: true, pagibig: true, withholdingTax: true },
  rates: DEFAULT_RATES,
  // Attendance and requests (shared/merf.js; to confirm with HR): the DTR records one time in and out a
  // day unless recordLunch (lunch out and in too, four entries); a MERF may be filed for the current pay
  // period and merfPeriodsBack before it; requests waiting this many days are reminded, then escalated.
  recordLunch: false,
  merfPeriodsBack: 1,
  // Faculty (HRIS PL-047; to confirm with HR): 'proportional' = a teacher with a teaching load is
  // charged only for the scheduled minutes of that load they missed; 'staff' = like other staff.
  facultyDeductions: 'proportional',
  requestReminders: { remindDays: 3, escalateDays: 5 },
};

export const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

// ---------- Dates & times ----------

export function toMinutes(hhmm) {
  if (!hhmm) return null;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function parseDate(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function formatDate(date) {
  return date.toISOString().slice(0, 10);
}

export function dayOfWeek(ymd) {
  return parseDate(ymd).getUTCDay();
}

export function eachDate(start, end) {
  const out = [];
  for (let d = parseDate(start); d <= parseDate(end); d = new Date(d.getTime() + 86400000)) {
    out.push(formatDate(d));
  }
  return out;
}

// The last day an employee serves in a pay period: its end, or the date of separation (the last day of
// service, paid as usual) when they leave during it. An active record with a date before the period is
// someone who came back: in service for all of it.
export function lastServiceDay(employee, periodStart, periodEnd) {
  const last = employee.separationDate;
  if (!last || last >= periodEnd || (employee.status === 'Active' && last < periodStart)) return periodEnd;
  return last;
}
// Whether scheduled work days are left in the period after that last day: only then is the pay for part of it.
export const leavesEarly = (last, periodEnd, workDays) => last < periodEnd && eachDate(last, periodEnd).slice(1).some((d) => workDays.includes(dayOfWeek(d)));

// Suggested pay period that contains `today` (YYYY-MM-DD).
export function currentPeriod(today, frequency) {
  const [y, m, d] = today.split('-').map(Number);
  const pad = (n) => String(n).padStart(2, '0');
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const ym = `${y}-${pad(m)}`;
  if (frequency === 'monthly') return { start: `${ym}-01`, end: `${ym}-${pad(lastDay)}` };
  return d <= 15
    ? { start: `${ym}-01`, end: `${ym}-15` }
    : { start: `${ym}-16`, end: `${ym}-${pad(lastDay)}` };
}

// ---------- Schedules & rates ----------

// The teaching load of a faculty member (HRIS PL-047): weekly blocks { day (0 Sun … 6 Sat), start,
// end, label } kept on the employee record (employee.teachingLoad.blocks). A day's blocks, as
// [startMinute, endMinute] pairs, sorted and with overlaps merged.
export const TEACHING_BLOCKS_MAX = 60;
export function dayBlocks(blocks, day) {
  const list = (blocks || [])
    .filter((b) => Number.isInteger(Number(b.day)) && Number(b.day) >= 0 && Number(b.day) <= 6 && Number(b.day) === day)
    .map((b) => [toMinutes(b.start), toMinutes(b.end)])
    .filter(([s, e]) => s != null && e != null && e > s)
    .sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const [s, e] of list) {
    const last = out[out.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}
const blockMinutes = (blocks) => blocks.reduce((n, [s, e]) => n + (e - s), 0);
// Minutes of the blocks inside [from, to).
export const minutesWithin = (blocks, from, to) => blocks.reduce((n, [s, e]) => n + Math.max(0, Math.min(e, to) - Math.max(s, from)), 0);
// Whether this employee is paid by the teaching load: Teaching category, a load on record with a valid
// block, the HR setting not switched to "like other staff", and government payroll (private-sector
// payroll keeps the work schedule).
export const byTeachingLoad = (employee, settings) => employee?.category === 'teaching' && settings?.facultyDeductions !== 'staff' && settings?.payrollSystem !== 'private'
  && (employee.teachingLoad?.blocks || []).some((b) => dayBlocks([b], Number(b.day)).length);

// flex: the employee is on flexible time (FLEX), so start and end times don't affect pay.
// faculty: paid by the teaching load (byTeachingLoad). Its work days stay those of the work schedule
// (faculty are 40-hour employees: a weekday without classes is a regular day, never a rest day, and
// leave counts working days as for staff), plus any day with classes outside them (loadDays).
export function scheduleFor(employee, settings) {
  const base = { ...settings.schedule, ...(employee.schedule || {}), flex: Boolean(employee.flexTime) };
  if (!byTeachingLoad(employee, settings)) return base;
  const blocks = employee.teachingLoad.blocks;
  const loadDays = [0, 1, 2, 3, 4, 5, 6].filter((d) => dayBlocks(blocks, d).length);
  const workDays = [...new Set([...(base.workDays || []), ...loadDays])].sort();
  return { ...base, flex: false, faculty: true, blocks, loadDays, workDays };
}
// Scheduled minutes of the teaching load on a date (0 when the day has no blocks).
export const facultyMinutesOn = (schedule, ymd) => (schedule.faculty ? blockMinutes(dayBlocks(schedule.blocks, dayOfWeek(ymd))) : 0);

export function hoursPerDay(schedule) {
  let span = toMinutes(schedule.shiftEnd) - toMinutes(schedule.shiftStart);
  if (span <= 0) span += 1440;
  const hours = (span - (Number(schedule.breakMinutes) || 0)) / 60;
  return hours > 0 ? hours : 8;
}

export function ratesFor(employee, settings) {
  const schedule = scheduleFor(employee, settings);
  const rate = Number(employee.rate) || 0;
  const factor = Number(settings.workDaysPerYear) || DEFAULT_SETTINGS.workDaysPerYear;
  const daily = employee.payType === 'daily' ? rate : (rate * 12) / factor;
  const monthly = employee.payType === 'daily' ? (rate * factor) / 12 : rate;
  return { monthly, daily, hourly: daily / hoursPerDay(schedule) };
}

// The lunch break actually taken, in minutes, when both lunch out and lunch in are recorded inside the
// day (in → lunch out → lunch in → out); null otherwise (the schedule's fixed break applies).
export function lunchBreak(entry, inM = toMinutes(entry.timeIn), outM = toMinutes(entry.timeOut)) {
  if (!entry.lunchOut || !entry.lunchIn || inM == null || outM == null) return null;
  if (outM <= inM) outM += 1440;
  const at = (t) => {
    let m = toMinutes(t);
    if (m < inM) m += 1440;
    return m;
  };
  const lo = at(entry.lunchOut);
  const li = at(entry.lunchIn);
  if (!(inM < lo && lo < li && li < outM)) return null;
  return { out: lo, in: li, minutes: li - lo };
}

// Late / undertime / overtime for a single DTR entry. On flexible time there is no late or
// undertime, and overtime is time worked beyond the scheduled daily hours, whenever it starts.
export function computeEntry(entry, schedule, settings) {
  const r = { workedMinutes: 0, lateMinutes: 0, undertimeMinutes: 0, overtimeMinutes: 0, restDay: false, leave: false, paidLeave: false, remote: Boolean(entry.remote), open: false, breakMinutes: 0, actualBreak: false, lunchLateMinutes: 0 };
  if (entry.type === 'leave') return { ...r, leave: true, paidLeave: entry.paid !== false };
  const blocks = schedule.faculty ? dayBlocks(schedule.blocks, dayOfWeek(entry.date)) : null;
  if (blocks) r.facultyMinutes = blockMinutes(blocks);
  // An approved remote-work day with no clock times counts as a full scheduled day (a faculty member's: its teaching load).
  if (entry.remote && !entry.timeIn) return { ...r, workedMinutes: blocks ? r.facultyMinutes : Math.round(hoursPerDay(schedule) * 60) };
  if (!entry.timeOut) return { ...r, open: true };

  const inM = toMinutes(entry.timeIn);
  let outM = toMinutes(entry.timeOut);
  if (outM <= inM) outM += 1440; // crossed midnight
  const span = outM - inM;
  // The lunch break (four entries a day, HR settings): with both lunch out and lunch in recorded, the
  // break actually taken is deducted, and a break longer than the schedule's counts as late (back
  // late from lunch). Otherwise the schedule's fixed break, as before. To confirm with HR.
  const lunch = lunchBreak(entry, inM, outM);
  const scheduledBreak = Number(schedule.breakMinutes) || 0;
  const breakMinutes = lunch ? lunch.minutes : span > 300 ? scheduledBreak : 0; // no break deducted for short days
  r.breakMinutes = breakMinutes;
  r.actualBreak = Boolean(lunch);
  r.workedMinutes = Math.max(0, span - breakMinutes);

  if (!schedule.workDays.includes(dayOfWeek(entry.date))) {
    r.restDay = true;
    r.overtimeMinutes = r.workedMinutes;
    return r;
  }
  // Faculty on a work day without classes: a regular day; nothing is late or under, and no overtime.
  if (blocks && !blocks.length) return r;

  // Faculty (PL-047): only the minutes of the day's teaching load count. Missed before the time in is
  // late (the grace period applies to the first block), after the time out is undertime, inside a
  // recorded lunch break is late from lunch; the gaps between blocks are never counted. No overtime
  // on a teaching day (overload is a separate rule).
  if (blocks) {
    // The grace period covers the first class only, and never more than that class (a 10-minute class
    // missed entirely is late even with 15 minutes of grace).
    const grace = Math.min(Number(settings.gracePeriodMinutes) || 0, blocks[0][1] - blocks[0][0]);
    const from = inM <= blocks[0][0] + grace ? Math.min(inM, blocks[0][0]) : inM;
    const late = minutesWithin(blocks, -Infinity, from);
    const under = minutesWithin(blocks, outM, Infinity);
    const away = lunch ? minutesWithin(blocks, Math.max(lunch.out, from), Math.min(lunch.in, outM)) : 0;
    r.lunchLateMinutes = away;
    r.lateMinutes = late + away;
    r.undertimeMinutes = under;
    r.overtimeMinutes = 0;
    return r;
  }

  const minOvertime = Number(settings.minimumOvertimeMinutes) || 0;
  if (schedule.flex) {
    const overtime = Math.max(0, r.workedMinutes - Math.round(hoursPerDay(schedule) * 60));
    r.overtimeMinutes = overtime >= minOvertime ? overtime : 0;
    return r;
  }
  const start = toMinutes(schedule.shiftStart);
  let end = toMinutes(schedule.shiftEnd);
  if (end <= start) end += 1440;
  const late = inM - start;
  r.lateMinutes = late > (Number(settings.gracePeriodMinutes) || 0) ? late : 0;
  r.lunchLateMinutes = lunch ? Math.max(0, lunch.minutes - scheduledBreak) : 0;
  r.lateMinutes += r.lunchLateMinutes;
  r.undertimeMinutes = Math.max(0, end - outM);
  const overtime = Math.max(0, outM - Math.max(end, inM));
  r.overtimeMinutes = overtime >= minOvertime ? overtime : 0;
  return r;
}

// ---------- Government contributions (employee + employer shares, monthly) ----------

const ratesOf = (settings) => ({ ...DEFAULT_RATES, ...(settings?.rates || {}) });

export function sssContribution(monthlyCompensation, r = DEFAULT_RATES.sss) {
  const half = r.mscStep / 2;
  let msc;
  if (monthlyCompensation < r.minMsc + half) msc = r.minMsc;
  else if (monthlyCompensation >= r.maxMsc - half) msc = r.maxMsc;
  else msc = r.minMsc + r.mscStep * (1 + Math.floor((monthlyCompensation - r.minMsc - half) / r.mscStep));
  return { msc, ee: round2(msc * r.eeRate), er: round2(msc * r.erRate), ec: msc < r.ecThreshold ? r.ecLow : r.ecHigh };
}

export function philhealthContribution(monthlyBasic, r = DEFAULT_RATES.philhealth) {
  const base = Math.min(Math.max(monthlyBasic, r.floor), r.ceiling);
  const half = round2((base * r.rate) / 2);
  return { ee: half, er: half };
}

export function pagibigContribution(monthlyBasic, r = DEFAULT_RATES.pagibig) {
  const base = Math.min(monthlyBasic, r.maxFundSalary);
  return { ee: round2(base * (monthlyBasic <= r.lowThreshold ? r.eeLowRate : r.eeRate)), er: round2(base * r.erRate) };
}

export function withholdingTax(taxableIncome, frequency, tables = DEFAULT_RATES.tax) {
  const table = [...(tables[frequency] || tables['semi-monthly'])].sort((a, b) => a.over - b.over);
  if (taxableIncome <= 0) return 0;
  const bracket = [...table].reverse().find((b) => taxableIncome > b.over) || table[0];
  return round2(bracket.base + (taxableIncome - bracket.over) * bracket.rate);
}

// ---------- Payslip ----------

// Holidays (shared/holidays.js records, or plain dates) by date, with their names.
export function holidayNames(holidays = []) {
  const out = new Map();
  for (const h of holidays instanceof Set ? [...holidays] : Array.isArray(holidays) ? holidays : []) {
    const date = typeof h === 'string' ? h : h?.date;
    if (date) out.set(date, out.has(date) ? `${out.get(date)} and ${h?.name || 'Holiday'}` : (typeof h === 'string' ? 'Holiday' : h.name || 'Holiday'));
  }
  return out;
}

// holidays: the holidays at the employee's campus (shared/holidays.js), or their dates. A holiday on a
// scheduled work day is not an absence; work on it is never late or undertime.
// asOf (YYYY-MM-DD): the day the run is computed. A scheduled day from then on with no record is a day
// ahead, not an absence: a payroll prepared before its period ends pays it.
export function computePayslip({ employee, entries, periodStart, periodEnd, settings, adjustments = {}, holidays = [], asOf = '' }) {
  const schedule = scheduleFor(employee, settings);
  const rates = ratesFor(employee, settings);
  const frequency = settings.payFrequency;
  const divisor = frequency === 'monthly' ? 1 : 2;

  const last = lastServiceDay(employee, periodStart, periodEnd);
  const inPeriod = entries.filter((e) => e.employeeId === employee.id && e.date >= periodStart && e.date <= last);
  const byDate = new Map(inPeriod.map((e) => [e.date, e]));

  const off = holidayNames(holidays);
  const att = { flex: schedule.flex, daysAhead: 0, scheduledDays: 0, daysPresent: 0, remoteDays: 0, leaveDays: 0, unpaidLeaveDays: 0, absentDays: 0, holidayDays: 0, lateMinutes: 0, undertimeMinutes: 0, overtimeMinutes: 0, restDayMinutes: 0, openEntries: 0, unapprovedOvertimeMinutes: 0, holidays: [] };

  for (const e of inPeriod) {
    const c = computeEntry(e, schedule, settings);
    if (c.open) att.openEntries += 1;
    if (c.restDay) {
      if (e.otApproved) att.restDayMinutes += c.overtimeMinutes;
      else att.unapprovedOvertimeMinutes += c.overtimeMinutes;
      continue;
    }
    if (!off.has(e.date)) {
      att.lateMinutes += c.lateMinutes;
      att.undertimeMinutes += c.undertimeMinutes;
    }
    if (e.otApproved) att.overtimeMinutes += c.overtimeMinutes;
    else att.unapprovedOvertimeMinutes += c.overtimeMinutes;
  }

  const hireDate = employee.hireDate || periodStart;
  for (const date of eachDate(periodStart, last)) {
    if (date < hireDate || !schedule.workDays.includes(dayOfWeek(date))) continue;
    att.scheduledDays += 1;
    const e = byDate.get(date);
    if (off.has(date)) {
      // A holiday: paid in the monthly salary, never an absence (work on it counts as a day present).
      att.holidays.push({ date, name: off.get(date), worked: Boolean(e && e.type === 'work') });
      if (!e || e.type !== 'work') {
        att.holidayDays += 1;
        continue;
      }
    }
    if (!e && asOf && date >= asOf) att.daysAhead += 1;
    else if (!e) att.absentDays += 1;
    else if (e.type === 'leave' && e.paid === false) att.unpaidLeaveDays += 1;
    else if (e.type === 'leave') att.leaveDays += 1;
    else {
      att.daysPresent += 1;
      if (e.remote) att.remoteDays += 1;
    }
  }

  // Monthly-rated employees get a fixed amount per period, less absences.
  // Daily-rated employees (and monthly-rated hires that started mid-period) are paid per day.
  const paidPerDay = employee.payType === 'daily' || hireDate > periodStart;
  // One who leaves mid-period is paid the scheduled days up to the last day of service, less absences.
  const basePay = paidPerDay ? (att.daysPresent + att.leaveDays) * rates.daily
    : leavesEarly(last, periodEnd, schedule.workDays) ? Math.min(rates.monthly / divisor, att.scheduledDays * rates.daily) : rates.monthly / divisor;
  // Unpaid leave (e.g. leave without pay) is deducted like an absence. With no day worked or on
  // paid leave, the whole base is deducted, even when the work-days factor would leave a remainder
  // (e.g. 312 days a year with a Monday-to-Friday schedule).
  const paidDays = att.daysPresent + att.leaveDays + att.daysAhead;
  const absenceDeduction = paidPerDay ? 0 : paidDays ? Math.min(basePay, (att.absentDays + att.unpaidLeaveDays) * rates.daily) : basePay;
  const tardinessDeduction = ((att.lateMinutes + att.undertimeMinutes) / 60) * rates.hourly;
  const basicPay = Math.max(0, basePay - absenceDeduction - tardinessDeduction);

  const overtimePay = (att.overtimeMinutes / 60) * rates.hourly * Number(settings.overtimeMultiplier || 1.25);
  const restDayPay = (att.restDayMinutes / 60) * rates.hourly * Number(settings.restDayMultiplier || 1.3);
  const otherEarnings = Number(adjustments.otherEarnings) || 0;
  const otherDeductions = Number(adjustments.otherDeductions) || 0;
  const grossPay = round2(basicPay + overtimePay + restDayPay + otherEarnings);
  // No pay in the period (e.g. no attendance yet): nothing to deduct from, no allowance.
  const noPay = grossPay <= 0;
  const allowance = noPay ? 0 : (Number(employee.allowance) || 0) / divisor; // de minimis, non-taxable

  const c = noPay ? {} : settings.contributions;
  const gov = ratesOf(settings);
  const sss = c.sss ? sssContribution(rates.monthly, gov.sss) : { ee: 0, er: 0, ec: 0 };
  const ph = c.philhealth ? philhealthContribution(rates.monthly, gov.philhealth) : { ee: 0, er: 0 };
  const hdmf = c.pagibig ? pagibigContribution(rates.monthly, gov.pagibig) : { ee: 0, er: 0 };
  const deductions = {
    sss: round2(sss.ee / divisor),
    philhealth: round2(ph.ee / divisor),
    pagibig: round2(hdmf.ee / divisor),
    withholdingTax: 0,
    otherDeductions: round2(otherDeductions),
  };
  const taxableIncome = round2(Math.max(0, grossPay - deductions.sss - deductions.philhealth - deductions.pagibig));
  if (c.withholdingTax && !employee.minimumWageEarner) deductions.withholdingTax = withholdingTax(taxableIncome, frequency, gov.tax);

  const totalDeductions = round2(Object.values(deductions).reduce((a, b) => a + b, 0));

  return {
    employeeId: employee.id,
    lastDay: last < periodEnd || employee.separationDate === periodEnd ? last : '',
    employee: {
      employeeNo: employee.employeeNo,
      name: `${employee.lastName}, ${employee.firstName}${employee.middleName ? ' ' + employee.middleName[0] + '.' : ''}`,
      position: employee.position || '',
      department: employee.department || '',
      tin: employee.tin || '',
      sssNo: employee.sssNo || '',
      philhealthNo: employee.philhealthNo || '',
      pagibigNo: employee.pagibigNo || '',
      bankName: employee.bankName || '',
      bankAccount: employee.bankAccount || '',
      payType: employee.payType,
      rate: Number(employee.rate) || 0,
    },
    rates: { monthly: round2(rates.monthly), daily: round2(rates.daily), hourly: round2(rates.hourly) },
    attendance: att,
    earnings: {
      basePay: round2(basePay),
      absenceDeduction: round2(absenceDeduction),
      tardinessDeduction: round2(tardinessDeduction),
      basicPay: round2(basicPay),
      overtimePay: round2(overtimePay),
      restDayPay: round2(restDayPay),
      otherEarnings: round2(otherEarnings),
    },
    allowance: round2(allowance),
    grossPay,
    taxableIncome,
    deductions,
    totalDeductions,
    employerShare: { sss: round2(sss.er / divisor), sssEc: round2(sss.ec / divisor), philhealth: round2(ph.er / divisor), pagibig: round2(hdmf.er / divisor) },
    netPay: round2(grossPay + allowance - totalDeductions),
    adjustments: { otherEarnings, otherDeductions, remarks: adjustments.remarks || '' },
  };
}

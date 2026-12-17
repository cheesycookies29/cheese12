// HRIS demo data: employee records for the demo school's teachers, registrar and staff
// (at every demo campus), HR, payroll and staff sign-ins, six weeks of attendance, leave
// requests in every state, MERFs (missing time entries: one approved, two waiting past the reminder
// and escalation days), and two finalized payroll runs. Added with the LMS demo data
// (server/demo.js) and removed with it. Every record has demo: true. The demo records the lunch break
// (four entries a day): it turns HR settings → Record the lunch break on while it is there, if it was off.
import { randomUUID } from 'node:crypto';
import { addDays } from './util.js';
import { currentPeriod, scheduleFor, dayOfWeek, eachDate, lunchBreak } from '../shared/calc.js';
import { formatSerial, DEFAULT_NUMBERING } from '../shared/numbering.js';
import { entryLabel } from '../shared/merf.js';
import { workDates, DEFAULT_LEAVE_TYPES } from '../shared/leave.js';
import { regularHolidays, holidaysAt, holidayDates } from '../shared/holidays.js';
import { computeRun, deleteEmployees, summarizeRun } from './hris.js';
import { clockInLocation, locationSettings } from './hris-geo.js';
import { salaryFor, BONUS_KINDS, DEDUCTION_TYPES } from '../shared/gov-pay.js';

// Government payroll: salary grade by position (CSC/DBM index of positions, typical for an SUC).
const SALARY_GRADE = {
  'Instructor I': 12, 'Instructor II': 13, 'Instructor III': 14,
  'Assistant Professor I': 15, 'Assistant Professor II': 16, 'Assistant Professor III': 17, 'Assistant Professor IV': 18,
  'Associate Professor I': 19, 'Associate Professor II': 20, 'Professor I': 24,
  'University Registrar': 22, 'HR Management Officer': 18, 'Accountant II': 16, 'College Librarian': 15,
  'Guidance Counselor': 12, 'University Nurse': 15, 'ICT Support Specialist': 11, 'Administrative Aide': 4,
  'Records Officer': 11, 'Cashier': 11, 'Laboratory Technician': 8, 'Driver': 3, 'Scholarship Coordinator': 11,
  'Campus Administrative Officer': 18, 'Administrative Assistant': 8,
};
// Appointment from the demo's employment status; daily-paid workers are job orders.
const APPOINTMENT = { Regular: 'Permanent', Probationary: 'Temporary', Contractual: 'Contractual', 'Part-time': 'Contract of service' };

const pad = (n) => String(n).padStart(2, '0');
const hhmm = (mins) => `${pad(Math.floor(mins / 60) % 24)}:${pad(mins % 60)}`;
const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

export function removeHrisDemo(data, files = null) {
  const empIds = new Set(data.employees.filter((e) => e.demo).map((e) => e.id));
  deleteEmployees(data, [...empIds], (id) => files?.remove(id));
  data.payrollRuns = data.payrollRuns.filter((r) => !r.demo);
  // Real draft payroll runs drop demo employees (as in the ERP); finalized runs are a record and stay as they were.
  for (const run of data.payrollRuns) {
    if (run.status !== 'draft' || !run.employeeIds.some((id) => empIds.has(id))) continue;
    run.employeeIds = run.employeeIds.filter((id) => !empIds.has(id));
    run.payslips = run.payslips.filter((p) => !empIds.has(p.employeeId));
    summarizeRun(run);
  }
  data.leaveAdjustments = data.leaveAdjustments.filter((a) => !a.demo);
  data.holidays = (data.holidays || []).filter((h) => !h.demo);
  // The lunch break, if the demo turned it on (and HR has not saved it since).
  if (data.hrSettings?.recordLunchByDemo) {
    data.hrSettings.recordLunch = false;
    delete data.hrSettings.recordLunchByDemo;
  }
  // A campus location the demo set (only where none had been set) goes with it.
  const locs = data.hrSettings?.locations || {};
  for (const [id, l] of Object.entries(locs)) if (l.demo) delete locs[id];
}

// people: { main, sipocot, pasacao, calabanga } campuses, the demo users by username, person() to add an account,
// rand() for repeatable "random" numbers, demoPdf() for a sample medical certificate.
export function addHrisDemo(data, today, { campuses, userByName, person, rand, files, demoPdf }) {
  // The demo uses the standard leave types; bring back any that were deleted (as in the ERP).
  for (const t of DEFAULT_LEAVE_TYPES) if (!data.leaveTypes.some((x) => x.id === t.id)) data.leaveTypes.push({ ...structuredClone(t), active: true });
  const now = new Date().toISOString();
  const add = (k, rec) => {
    const r = { id: randomUUID(), demo: true, createdAt: now, ...rec };
    data[k].push(r);
    return r;
  };
  const { main, sipocot, pasacao, calabanga } = campuses;
  const s = data.hrSettings;
  // Four entries a day (time in, lunch out, lunch in, time out) while the demo is there.
  if (!s.recordLunch) Object.assign(s, { recordLunch: true, recordLunchByDemo: true });
  // Lunch times from their own sequence, so the rest of the demo stays as it was.
  let seed = 7;
  const lunchRand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const taken = new Set(data.employees.map((e) => e.employeeNo));
  let n = 0;
  const nextNo = () => {
    let no;
    do no = `D-${String(++n).padStart(4, '0')}`;
    while (taken.has(no));
    return no;
  };
  const birth = (age, monthDay) => `${Number(today.slice(0, 4)) - age}-${monthDay}`;
  // An age that fits the date hired: 22 to 33 when hired (so at least 21 on that day), at most 57 now.
  const ageFor = (hireDate, r) => Math.min(57, Number(today.slice(0, 4)) - Number(String(hireDate || today).slice(0, 4)) + 22 + Math.floor(r * 12));
  const thisMonth = today.slice(5, 7);
  const OFFICE = { shiftStart: '08:00', shiftEnd: '17:00', breakMinutes: 60, workDays: [1, 2, 3, 4, 5] };
  const GUARD = { shiftStart: '06:00', shiftEnd: '15:00', breakMinutes: 60, workDays: [1, 2, 3, 4, 5, 6] };

  // [first, last, gender, position, department, category, payType, rate, campus, account username or null, extra]
  const PEOPLE = [
    ['Maria', 'Santos', 'Female', 'Assistant Professor II', 'College of Computing', 'teaching', 'monthly', 46000, main, 'teacher.demo', { birthDate: birth(41, `${thisMonth}-21`), hireDate: '2014-06-02', employmentStatus: 'Regular' }],
    ['Juan', 'Dela Cruz', 'Male', 'Instructor III', 'College of Computing', 'teaching', 'monthly', 36000, main, 'jdelacruz.demo', { hireDate: '2018-08-01' }],
    ['Ana', 'Ramos', 'Female', 'Associate Professor I', 'General Education', 'teaching', 'monthly', 52000, main, 'aramos.demo', { hireDate: '2009-06-15', flexTime: true }],
    ['Leo', 'Mercado', 'Male', 'Instructor I', 'College of Computing', 'teaching', 'monthly', 30000, main, 'lmercado.demo', { hireDate: '2024-08-05', employmentStatus: 'Probationary' }],
    ['Grace', 'Aquino', 'Female', 'Instructor II', 'General Education', 'teaching', 'monthly', 33000, main, 'gaquino.demo', { hireDate: '2021-01-11' }],
    ['Ramon', 'Villareal', 'Male', 'Professor I', 'College of Agriculture', 'teaching', 'monthly', 61000, main, 'rvillareal.demo', { hireDate: '2003-06-16', flexTime: true, birthDate: birth(55, `${thisMonth}-09`) }],
    ['Liza', 'Gonzales', 'Female', 'Instructor III', 'College of Business', 'teaching', 'monthly', 36000, main, 'lgonzales.demo', { hireDate: '2017-06-05' }],
    ['Mark', 'Torres', 'Male', 'Instructor I', 'College of Education', 'teaching', 'monthly', 30000, main, 'mtorres.demo', { hireDate: '2025-01-06', employmentStatus: 'Probationary' }],
    ['Paulo', 'Sison', 'Male', 'Instructor II', 'College of Computing', 'teaching', 'monthly', 33000, main, 'psison.demo', { hireDate: '2022-06-06' }],
    ['Rhea', 'Manalastas', 'Female', 'Instructor I', 'General Education', 'teaching', 'monthly', 30000, main, 'rmanalastas.demo', { hireDate: '2025-06-02', employmentStatus: 'Probationary' }],
    ['Josephine', 'Cabrera', 'Female', 'Assistant Professor I', 'College of Business', 'teaching', 'monthly', 42000, main, 'jcabrera.demo', { hireDate: '2013-06-03' }],
    ['Victor', 'Bayani', 'Male', 'Instructor III', 'College of Agriculture', 'teaching', 'monthly', 36000, main, 'vbayani.demo', { hireDate: '2016-08-01', employmentStatus: 'Part-time' }],
    ['Rosa', 'Villanueva', 'Female', 'University Registrar', "Registrar's Office", 'non-teaching', 'monthly', 42000, main, 'registrar.demo', { hireDate: '2012-03-01' }],
    ['Josefina', 'Dimaculangan', 'Female', 'HR Management Officer', 'Human Resources', 'non-teaching', 'monthly', 40000, main, 'hr.demo', { hireDate: '2015-02-02' }],
    ['Benjamin', 'Soriano', 'Male', 'Accountant II', 'Accounting Office', 'non-teaching', 'monthly', 34000, main, 'payroll.demo', { hireDate: '2019-07-15' }],
    ['Nestor', 'Abello', 'Male', 'College Librarian', 'Library', 'non-teaching', 'monthly', 28000, main, 'staff.demo', { hireDate: '2020-09-01' }],
    ['Cecilia', 'Navarro', 'Female', 'Guidance Counselor', 'Guidance Office', 'non-teaching', 'monthly', 31000, main, null, { hireDate: '2016-06-01', birthDate: birth(38, `${thisMonth}-27`) }],
    ['Dolores', 'Bautista', 'Female', 'University Nurse', 'Health Services', 'non-teaching', 'monthly', 29000, main, null, { hireDate: '2022-02-14' }],
    ['Paolo', 'Ilagan', 'Male', 'ICT Support Specialist', 'ICT Office', 'non-teaching', 'monthly', 27000, main, null, { hireDate: '2023-04-03', employmentStatus: 'Contractual' }],
    ['Rogelio', 'Pascual', 'Male', 'Security Guard', 'General Services', 'non-teaching', 'daily', 450, main, null, { hireDate: '2019-01-07', schedule: GUARD, employmentStatus: 'Contractual' }],
    ['Ernesto', 'Lacson', 'Male', 'Utility Worker', 'General Services', 'non-teaching', 'daily', 420, main, null, { hireDate: '2021-05-03', minimumWageEarner: true }],
    ['Teresita', 'Manalo', 'Female', 'Administrative Aide', "Registrar's Office", 'non-teaching', 'monthly', 18500, main, null, { hireDate: '2018-10-01', minimumWageEarner: true }],
    ['Arlene', 'Sarmiento', 'Female', 'Records Officer', "Registrar's Office", 'non-teaching', 'monthly', 24000, main, null, { hireDate: '2020-01-13' }],
    ['Joven', 'Tabuena', 'Male', 'Cashier', 'Accounting Office', 'non-teaching', 'monthly', 23000, main, null, { hireDate: '2019-04-01' }],
    ['Melchor', 'Dela Paz', 'Male', 'Laboratory Technician', 'College of Computing', 'non-teaching', 'monthly', 21000, main, null, { hireDate: '2023-07-03', employmentStatus: 'Contractual' }],
    ['Lucita', 'Robles', 'Female', 'Canteen Supervisor', 'General Services', 'non-teaching', 'daily', 430, main, null, { hireDate: '2017-06-05', minimumWageEarner: true }],
    ['Bernardo', 'Ignacio', 'Male', 'Driver', 'General Services', 'non-teaching', 'daily', 460, main, null, { hireDate: '2015-11-02', schedule: { ...OFFICE, shiftStart: '07:00', shiftEnd: '16:00' } }],
    ['Clarissa', 'Mendiola', 'Female', 'Scholarship Coordinator', 'Office of Student Affairs', 'non-teaching', 'monthly', 29000, main, null, { hireDate: '2021-03-01' }],
    // The smaller campuses: their teachers (LMS accounts) and two staff each
    ['Elena', 'Bonifacio', 'Female', 'Instructor II', 'Faculty', 'teaching', 'monthly', 33000, sipocot, 'ebonifacio.demo', { hireDate: '2019-06-03' }],
    ['Rico', 'Abad', 'Male', 'Instructor I', 'General Education', 'teaching', 'monthly', 30000, sipocot, 'rabad.demo', { hireDate: '2023-06-05' }],
    ['Marites', 'Ocampo', 'Female', 'Campus Administrative Officer', 'Campus Office', 'non-teaching', 'monthly', 32000, sipocot, null, { hireDate: '2016-01-04' }],
    ['Danilo', 'Rivera', 'Male', 'Security Guard', 'General Services', 'non-teaching', 'daily', 450, sipocot, null, { hireDate: '2020-02-03', schedule: GUARD, employmentStatus: 'Contractual' }],
    ['Teresa', 'Llamas', 'Female', 'Instructor III', 'Faculty', 'teaching', 'monthly', 36000, pasacao, 'tllamas.demo', { hireDate: '2015-06-01' }],
    ['Dennis', 'Ortiz', 'Male', 'Instructor I', 'General Education', 'teaching', 'monthly', 30000, pasacao, 'dortiz.demo', { hireDate: '2024-01-08', employmentStatus: 'Probationary' }],
    ['Lourdes', 'Santiago', 'Female', 'Administrative Assistant', 'Campus Office', 'non-teaching', 'monthly', 22000, pasacao, null, { hireDate: '2021-08-02' }],
    ['Gloria', 'Pineda', 'Female', 'Assistant Professor I', 'Faculty', 'teaching', 'monthly', 42000, calabanga, 'gpineda.demo', { hireDate: '2011-06-06' }],
    ['Arnel', 'Cruzado', 'Male', 'Instructor II', 'General Education', 'teaching', 'monthly', 33000, calabanga, 'acruzado.demo', { hireDate: '2020-06-01' }],
    ['Romeo', 'Valdez', 'Male', 'Farm Technician', 'Campus Farm', 'non-teaching', 'daily', 480, calabanga, null, { hireDate: '2018-03-05', schedule: { ...OFFICE, shiftStart: '07:00', shiftEnd: '16:00' } }],
  ];

  // HR, payroll and staff sign-ins (the HRIS-only account types)
  const hrisAccount = (role, username, name, campusIds) => person(role, username, name, { campusIds });
  hrisAccount('hr', 'hr.demo', 'Josefina Dimaculangan', [main.id, sipocot.id]); // HR for two campuses
  hrisAccount('payroll', 'payroll.demo', 'Benjamin Soriano', [main.id]);
  hrisAccount('staff', 'staff.demo', 'Nestor Abello', [main.id]);

  // A position's code in an item number: its initials (or a one-word title's first four letters) and
  // its rank as a number: Instructor III → INST3, Administrative Officer II → AO2.
  const itemCode = (title) => {
    const words = title.replace(/\s*\(.*\)$/, '').split(/\s+/).filter(Boolean);
    const rank = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'].indexOf(words.at(-1)) + 1;
    if (rank) words.pop();
    return (words.length === 1 ? words[0].slice(0, 4) : words.map((w) => w[0]).join('')).toUpperCase() + (rank || '');
  };
  const campusCode = (e) => (data.campuses.find((c) => c.id === e.campusId)?.code || 'CAM').toUpperCase();
  const emps = PEOPLE.map(([firstName, lastName, gender, position, department, category, payType, rate, campus, username, extra]) => {
    const emp = add('employees', {
      employeeNo: nextNo(), firstName, middleName: '', lastName, gender, civilStatus: rand() < 0.6 ? 'Married' : 'Single',
      email: `${firstName}.${lastName}`.toLowerCase().replace(/\s+/g, '') + '@example.edu', phone: `09${String(Math.floor(rand() * 1e9)).padStart(9, '0')}`,
      birthDate: birth(ageFor(extra.hireDate, rand()), `${pad(1 + Math.floor(rand() * 12))}-${pad(1 + Math.floor(rand() * 28))}`),
      address: `${campus === main ? 'Naga City' : campus.name.replace(/ Campus.*/, '')}, Camarines Sur`, position, department, category,
      employmentStatus: 'Regular', status: 'Active', payType, rate, allowance: payType === 'monthly' ? 2000 : 0,
      minimumWageEarner: false, flexTime: false, campusId: campus.id, schedule: OFFICE,
      tin: `${100 + Math.floor(rand() * 900)}-${100 + Math.floor(rand() * 900)}-${100 + Math.floor(rand() * 900)}-000`,
      sssNo: `34-${String(Math.floor(rand() * 1e7)).padStart(7, '0')}-${Math.floor(rand() * 10)}`,
      philhealthNo: `12-${String(Math.floor(rand() * 1e9)).padStart(9, '0')}-${Math.floor(rand() * 10)}`,
      pagibigNo: String(Math.floor(1e11 + rand() * 9e11)),
      bankName: payType === 'monthly' ? 'Land Bank of the Philippines' : '', bankAccount: payType === 'monthly' ? String(Math.floor(1e9 + rand() * 9e9)) : '',
      emergencyContactName: `${['Jose', 'Maria', 'Carmen', 'Antonio'][Math.floor(rand() * 4)]} ${lastName}`, emergencyContactPhone: `09${String(Math.floor(rand() * 1e9)).padStart(9, '0')}`,
      ...extra,
    });
    const account = username && userByName(username);
    if (account) {
      account.employeeId = emp.id;
      if (account.role === 'teacher') account.employeeNo ||= emp.employeeNo;
    }
    return emp;
  });
  const byName = (first) => emps.find((e) => e.firstName === first);

  // ----- Pay periods: two finished ones, and the current one (attendance up to today) -----
  const p0 = currentPeriod(today, s.payFrequency);
  const p1 = currentPeriod(addDays(p0.start, -1), s.payFrequency);
  const p2 = currentPeriod(addDays(p1.start, -1), s.payFrequency);

  // ----- Holidays: the regular holidays of the demo's years (HR settings → Holidays), for every campus;
  // nobody works on them, and they are not absences. The dates can be changed on the list. -----
  data.holidays ||= [];
  for (const y of new Set([Number(p2.start.slice(0, 4)), Number(today.slice(0, 4))])) {
    for (const h of regularHolidays(y)) if (!data.holidays.some((x) => !x.campusId && x.date === h.date)) add('holidays', { ...h, campusId: null, createdBy: 'Demo school' });
  }
  const offAt = (emp) => holidaysAt(data.holidays, emp.campusId);

  // ----- Leave requests: approved (in the DTR), pending, rejected, upcoming -----
  const hr = userByName('hr.demo');
  const requestFor = (emp, typeId, start, end, status, reason, extra = {}) => {
    const dates = workDates(emp, s, start, end, offAt(emp));
    if (!dates.length) return null;
    const type = data.leaveTypes.find((t) => t.id === typeId);
    if (typeId && !type) return null;
    // Filed five days before the first day, and decided two days later: never after today (a request for
    // leave that starts next week was filed already, not on a day still to come).
    const notAfterToday = (d) => (d > today ? today : d);
    const filedOn = notAfterToday(addDays(dates[0], -5));
    const decidedOn = notAfterToday(addDays(dates[0], -3)) < filedOn ? filedOn : notAfterToday(addDays(dates[0], -3));
    const r = add('requests', {
      employeeId: emp.id, kind: typeId ? 'leave' : 'remote', leaveTypeId: typeId, startDate: dates[0], endDate: dates.at(-1), days: dates.length, reason,
      status, filedAt: `${filedOn}T01:00:00.000Z`, filedBy: userByName('staff.demo')?.id || null, ...extra,
    });
    if (status !== 'pending') Object.assign(r, { decidedAt: `${decidedOn}T02:00:00.000Z`, decidedBy: hr?.id || null, decidedByName: 'Josefina Dimaculangan', decisionNote: status === 'rejected' ? 'Enrollment week: please file for another date.' : '' });
    if (status === 'approved') {
      for (const date of dates) {
        if (r.kind === 'leave') add('timeEntries', { employeeId: emp.id, date, type: 'leave', leaveTypeId: type.id, paid: type.paid, timeIn: null, timeOut: null, otApproved: false, remote: false, notes: `${type.name} (approved request)`, requestId: r.id });
        else add('timeEntries', { employeeId: emp.id, date, type: 'work', timeIn: null, timeOut: null, otApproved: false, remote: true, notes: 'Remote work (approved request)', requestId: r.id });
      }
    }
    return r;
  };
  const workdayFrom = (date, emp, step = 1) => {
    let d = date;
    while (!scheduleFor(emp, s).workDays.includes(dayOfWeek(d))) d = addDays(d, step);
    return d;
  };
  const ago = (days, emp) => workdayFrom(addDays(today, -days), emp, -1);
  const ahead = (days, emp) => workdayFrom(addDays(today, days), emp, 1);
  requestFor(byName('Juan'), 'vl', ago(19, byName('Juan')), ago(18, byName('Juan')), 'approved', 'Family event in Naga.');
  requestFor(byName('Grace'), 'sl', ago(9, byName('Grace')), ago(9, byName('Grace')), 'approved', 'Fever.');
  requestFor(byName('Nestor'), 'vl', ago(26, byName('Nestor')), ago(26, byName('Nestor')), 'approved', 'Personal errand.');
  requestFor(byName('Paolo'), null, ago(6, byName('Paolo')), ago(6, byName('Paolo')), 'approved', 'Server migration from home, after hours.');
  requestFor(byName('Liza'), 'vl', ahead(7, byName('Liza')), ahead(8, byName('Liza')), 'approved', 'Out-of-town trip.');
  requestFor(byName('Leo'), 'vl', ahead(14, byName('Leo')), ahead(14, byName('Leo')), 'rejected', 'Birthday.');
  requestFor(byName('Mark'), 'vl', ahead(10, byName('Mark')), ahead(11, byName('Mark')), 'pending', 'Sister’s wedding in Legazpi.');
  requestFor(byName('Elena'), null, ahead(3, byName('Elena')), ahead(3, byName('Elena')), 'pending', 'Preparing modules from home.');
  // A sick leave of four days needs a medical certificate (over 3 days): this one has it attached.
  const cecilia = byName('Cecilia');
  const sick = requestFor(cecilia, 'sl', ahead(1, cecilia), workDates(cecilia, s, ahead(1, cecilia), addDays(ahead(1, cecilia), 6), offAt(cecilia))[3] || ahead(4, cecilia), 'pending', 'Minor surgery and recovery.');
  if (sick && files) {
    const owner = { id: userByName('staff.demo')?.id || 'demo' };
    const meta = files.save({ name: 'Medical certificate.pdf', type: 'application/pdf', data: demoPdf('MEDICAL CERTIFICATE', [`Patient: ${cecilia.firstName} ${cecilia.lastName}`, 'Diagnosis: for minor surgery (excision of cyst)', `Recommended rest: ${sick.days} days`, 'Bicol Medical Center (demo document)']).toString('base64') }, { owner });
    Object.assign(meta, { private: true, purpose: 'hr-certificate', demo: true });
    sick.attachment = { id: meta.id, name: meta.name, type: meta.mime, size: meta.size, uploadedAt: now };
  }
  // A carry-over from last year, recorded by HR.
  add('leaveAdjustments', { employeeId: byName('Ana').id, leaveTypeId: 'vl', year: Number(today.slice(0, 4)), days: 3, reason: 'Carry-over from last year (approved by the President).', at: `${today.slice(0, 4)}-01-15T01:00:00.000Z`, by: 'Josefina Dimaculangan' });

  // ----- Attendance from the start of the earlier finished period to today -----
  const skipToday = new Set(['Maria', 'Nestor']); // they clock in themselves in the demo
  for (const emp of emps) {
    const sch = scheduleFor(emp, s);
    const start = minutes(sch.shiftStart);
    const end = minutes(sch.shiftEnd);
    const off = holidayDates(offAt(emp));
    for (const date of eachDate(p2.start, today)) {
      if (!sch.workDays.includes(dayOfWeek(date)) || date < emp.hireDate) continue;
      // Nobody works on a holiday. The day is still drawn, so the rest of the demo stays as it was.
      const put = (rec) => !off.has(date) && add('timeEntries', rec);
      if (data.timeEntries.some((e) => e.employeeId === emp.id && e.date === date)) continue;
      if (date === today && skipToday.has(emp.firstName)) continue;
      const r = rand();
      if (r < 0.03 && date !== today) continue; // absent
      const lateBy = r < 0.15 ? 5 + Math.floor(rand() * 35) : 0;
      const timeIn = hhmm(start - (lateBy ? -lateBy : Math.floor(rand() * 20)));
      if (date === today) {
        if (rand() < 0.85) put({ employeeId: emp.id, date, type: 'work', timeIn, timeOut: null, otApproved: false, remote: false, notes: '', clockedIn: true });
        continue;
      }
      const overtime = rand() < 0.1 ? 60 + Math.floor(rand() * 4) * 30 : 0;
      const early = rand() < 0.04 ? 30 + Math.floor(rand() * 60) : 0; // left early (undertime)
      const timeOut = hhmm(end + (overtime || Math.floor(rand() * 15)) - early);
      // Lunch out about four hours after the shift starts, for the schedule's hour (so the demo's pay
      // is as with two entries a day).
      const out = start + 240 + Math.floor(lunchRand() * 10);
      const back = out + (Number(sch.breakMinutes) || 60);
      const lunch = { lunchOut: hhmm(out), lunchIn: hhmm(back) };
      put({ employeeId: emp.id, date, type: 'work', timeIn, timeOut, ...(lunchBreak({ timeIn, timeOut, ...lunch }) ? lunch : {}), otApproved: overtime > 0 && rand() < 0.6, remote: false, notes: overtime ? 'Stayed for enrollment' : '', clockedIn: true });
    }
  }

  // ----- MERFs (missing time entries), in the current pay period (the earlier ones are paid) -----
  //  - Juan forgot his lunch in: he filed a MERF and HR approved it (the day shows the trail);
  //  - Liza's MERF for a lunch out has waited past the reminder day; Paulo's past the escalation day;
  //  - Nestor (staff.demo) has a lunch in missing, not filed yet, to try it.
  const merfFormat = data.settings?.numbering?.merf || DEFAULT_NUMBERING.merf;
  const merfYear = today.slice(0, 4);
  let merfSerial = data.requests.filter((r) => r.kind === 'merf' && String(r.no || '').includes(merfYear)).reduce((m, r) => Math.max(m, Number((String(r.no).match(/(\d+)$/) || [])[1]) || 0), 0);
  const dayOf = (emp, days) => {
    const d = ago(days, emp);
    return d >= p0.start && d < today ? d : null;
  };
  const entryOn = (emp, date) => data.timeEntries.find((e) => e.employeeId === emp.id && e.date === date && e.type === 'work' && e.timeIn && e.timeOut && !e.remote);
  const at = (date, time) => new Date(`${date}T${time}:00`).toISOString();
  const merf = (emp, username, days, missing, { filedDaysAgo, reason, approve = false }) => {
    const date = dayOf(emp, days);
    const entry = date && entryOn(emp, date);
    if (!entry || !entry.lunchOut || !entry.lunchIn) return null;
    const filedOn = addDays(today, -filedDaysAgo) > date ? addDays(today, -filedDaysAgo) : addDays(date, 1);
    if (filedOn > today) return null;
    const entries = Object.fromEntries(missing.map((k) => [k, entry[k]]));
    for (const k of missing) entry[k] = null;
    const account = userByName(username) || null;
    const filedAt = at(filedOn, '08:15');
    const r = add('requests', {
      no: formatSerial(merfFormat, { date: today, serial: ++merfSerial }), employeeId: emp.id, kind: 'merf', leaveTypeId: null, date, startDate: date, endDate: date, days: 0,
      entries, missing, reason, status: 'pending', filedAt, submittedAt: filedAt, filedBy: account?.id || null, filedByName: `${emp.firstName} ${emp.lastName}`,
      history: [{ action: 'filed', at: filedAt, by: account?.id || null, byName: `${emp.firstName} ${emp.lastName}`, note: '' }],
    });
    if (approve) {
      const decidedAt = at(addDays(filedOn, 1) > today ? filedOn : addDays(filedOn, 1), '09:30');
      Object.assign(r, { status: 'approved', decidedAt, decidedBy: hr?.id || null, decidedByName: 'Josefina Dimaculangan', decisionNote: 'Checked against the faculty room logbook.', entryId: entry.id });
      r.history.push({ action: 'approved', at: decidedAt, by: hr?.id || null, byName: 'Josefina Dimaculangan', note: r.decisionNote });
      for (const k of missing) entry[k] = entries[k];
      entry.corrections = [{
        requestId: r.id, no: r.no, newRecord: false, fields: missing.map((k) => ({ field: k, label: entryLabel(k), from: null, to: entries[k] })),
        filedAt, filedByName: r.filedByName, approvedAt: decidedAt, approvedBy: hr?.id || null, approvedByName: 'Josefina Dimaculangan',
      }];
    }
    return r;
  };
  if (byName('Juan')) merf(byName('Juan'), 'jdelacruz.demo', 6, ['lunchIn'], { filedDaysAgo: 5, reason: 'Forgot to clock in after lunch: I went straight to my 1 PM class.', approve: true });
  if (byName('Liza')) merf(byName('Liza'), 'lgonzales.demo', 5, ['lunchOut'], { filedDaysAgo: 4, reason: 'The time clock was busy at noon and I did not wait.' });
  if (byName('Paulo')) merf(byName('Paulo'), 'psison.demo', 8, ['lunchOut', 'lunchIn'], { filedDaysAgo: 6, reason: 'Lunch meeting with the IT vendor in town; the clock was off when I left and came back.' });
  // Nestor's lunch in, missing from a recent day (he files the MERF himself in the walkthrough).
  const nestorDay = byName('Nestor') && dayOf(byName('Nestor'), 2);
  const nestorEntry = nestorDay && entryOn(byName('Nestor'), nestorDay);
  if (nestorEntry?.lunchIn) nestorEntry.lunchIn = null;

  // ----- Clock-in locations for the last week at the main campus (from the ERP's geotagging) -----
  // A campus point (only if the school has not set one), then where each clock-in was made:
  // mostly on campus, a few from far away, a few with no location (permission denied).
  data.hrSettings.locations ||= {};
  if (!data.hrSettings.locations[main.id]) data.hrSettings.locations[main.id] = { officeLabel: 'Main campus', officeLat: 13.58761, officeLng: 123.28263, radius: 300, retentionDays: 365, demo: true };
  const office = locationSettings(data, main.id);
  if (office.officeLat != null) {
    const mainIds = new Set(emps.filter((e) => e.campusId === main.id).map((e) => e.id));
    for (const e of data.timeEntries) {
      if (!e.demo || !e.clockedIn || !e.timeIn || !mainIds.has(e.employeeId) || e.date < addDays(today, -7)) continue;
      const r = rand();
      const source = rand() < 0.3 ? 'kiosk' : 'self';
      const at = new Date(`${e.date}T${e.timeIn}:00`);
      const jitter = () => (rand() - 0.5) * 0.002; // within about 110 m
      const body = r < 0.04 ? { locationError: rand() < 0.5 ? 'denied' : 'timeout' }
        : r < 0.1 ? { location: { lat: office.officeLat + 0.02 + rand() * 0.04, lng: office.officeLng - 0.03 - rand() * 0.05, accuracy: 12 + Math.floor(rand() * 30) } }
        : { location: { lat: office.officeLat + jitter(), lng: office.officeLng + jitter(), accuracy: 8 + Math.floor(rand() * 40) } };
      e.clockInLocation = clockInLocation(office, body, source, at);
    }
  }

  // ----- Government payroll: salary grades and steps, appointments, RATA, loans -----
  const gov = s.payrollSystem === 'government';
  if (gov) {
    const itemNos = new Set(data.employees.map((x) => x.plantillaItem).filter(Boolean));
    for (const e of emps) {
      const daily = e.payType === 'daily';
      e.appointment = daily && e.position !== 'Driver' ? 'Job order' : APPOINTMENT[e.employmentStatus] || 'Permanent';
      e.employmentStatus = e.appointment;
      e.gsisNo = e.appointment === 'Job order' || e.appointment === 'Contract of service' ? '' : String(Math.floor(2e9 + rand() * 7e9));
      const sg = SALARY_GRADE[e.position];
      if (sg && !['Job order', 'Contract of service'].includes(e.appointment)) {
        const years = Math.max(0, Number(today.slice(0, 4)) - Number(e.hireDate.slice(0, 4)));
        Object.assign(e, { salaryGrade: sg, step: Math.min(8, 1 + Math.floor(years / 3)), payType: 'monthly', minimumWageEarner: false });
        e.rate = salaryFor(e.salaryGrade, e.step, today);
        // An item number in DBM's style (position code, campus, year created; DBM issues the real ones), unique within the demo.
        const base = `${itemCode(e.position)}-${campusCode(e)}-${e.hireDate.slice(0, 4)}`;
        let no = base;
        for (let k = 2; itemNos.has(no); k++) no = `${base}-${k}`;
        itemNos.add(no);
        e.plantillaItem = no;
      }
      e.pera = !['Job order', 'Contract of service'].includes(e.appointment);
      e.allowance = 0;
    }
    // RATA for the officials: the dean of agriculture and the Sipocot campus administrator.
    Object.assign(byName('Ramon'), { position: 'Professor I (College Dean)', rataRepresentation: 6500, rataTransportation: 6500 });
    Object.assign(byName('Marites'), { rataRepresentation: 5500, rataTransportation: 5500 });
    // Loans and other deductions, already running for a while.
    const loan = (first, type, monthly, startMonth, total, reference = '') => add('payrollDeductions', { employeeId: byName(first).id, type, name: DEDUCTION_TYPES.find((t) => t.code === type)?.name || type, reference, monthly, total, startDate: `${startMonth}-01`, endDate: null, notes: '', createdBy: 'Benjamin Soriano' });
    const ym = (monthsBack) => {
      const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() - monthsBack);
      return d.toISOString().slice(0, 7);
    };
    data.payrollDeductions ||= [];
    loan('Maria', 'GSIS-CONSO', 6200, ym(20), 148800, 'CL-2025-118204');
    loan('Maria', 'HDMF-MPL', 1850, ym(15), 44400, 'MPL-7741-2025');
    loan('Maria', 'UNION', 200, ym(30), null);
    loan('Juan', 'GSIS-MPL', 3500, ym(10), 84000, 'MPL-2026-0311');
    loan('Ramon', 'GSIS-POLICY', 2000, ym(8), 24000, 'PL-55120');
    loan('Ramon', 'PROVIDENT', 500, ym(40), null);
    loan('Josefina', 'HDMF-CAL', 1100, ym(9), 13200, 'CAL-2026-0042');
    loan('Teresita', 'COOP', 14000, ym(2), 84000, 'COOP-0098'); // too much for her pay: held back by the P5,000 floor
    loan('Nestor', 'UNION', 150, ym(30), null);
    loan('Grace', 'HDMF-MP2', 1000, ym(6), null, 'MP2-31002');
  }

  // ----- Payroll: both finished periods are finalized at the main campus; the latest at Sipocot -----
  const finalize = (r, at) => {
    Object.assign(r, { status: 'finalized', finalizedAt: at, finalizedBy: 'Benjamin Soriano' });
    for (const p of r.payslips) {
      if (!p.leave?.chargedToLeaveDays) continue;
      add('leaveAdjustments', { employeeId: p.employeeId, leaveTypeId: s.gov.vacationLeaveId, year: Number(r.periodEnd.slice(0, 4)), days: -p.leave.chargedToLeaveDays, reason: `Tardiness and undertime, ${r.periodStart} to ${r.periodEnd} (${p.leave.tardinessMinutes} min)`, at, by: 'Benjamin Soriano', runId: r.id });
    }
  };
  const run = (campus, period) => {
    const employeeIds = data.employees.filter((e) => e.campusId === campus.id && e.status === 'Active' && e.hireDate <= period.end).map((e) => e.id);
    if (!employeeIds.length || data.payrollRuns.some((r) => r.campusId === campus.id && (!r.kind || r.kind === 'regular') && r.periodStart <= period.end && period.start <= r.periodEnd)) return;
    const r = add('payrollRuns', { campusId: campus.id, campusName: campus.name, system: s.payrollSystem, kind: 'regular', periodStart: period.start, periodEnd: period.end, payDate: period.end, status: 'draft', employeeIds, payslips: [] });
    computeRun(data, r);
    if (campus === main && period === p1) {
      const slip = r.payslips.find((p) => p.employeeId === byName('Maria').id);
      if (slip) slip.adjustments = { otherEarnings: 1500, otherDeductions: 0, remarks: 'Honorarium: thesis panel' };
      computeRun(data, r);
    }
    finalize(r, `${period.end}T09:00:00.000Z`);
  };
  run(main, p2);
  run(main, p1);
  run(sipocot, p1);

  // ----- Bonuses at the main campus: this year's mid-year bonus (paid), and the year-end bonus
  // and cash gift as a draft once October has ended (released from 15 November) -----
  if (gov) {
    const year = Number(today.slice(0, 4));
    const bonus = (kind, payDate, final) => {
      if (today < payDate.slice(0, 8) + '01' || data.payrollRuns.some((r) => r.campusId === main.id && r.kind === kind && Number(r.year) === year)) return;
      const employeeIds = data.employees.filter((e) => e.campusId === main.id && e.status === 'Active' && e.hireDate <= payDate).map((e) => e.id);
      const r = add('payrollRuns', { campusId: main.id, campusName: main.name, system: 'government', kind, year, name: `${BONUS_KINDS[kind].name} ${year}`, periodStart: payDate, periodEnd: payDate, payDate, status: 'draft', employeeIds, payslips: [] });
      computeRun(data, r);
      if (final) finalize(r, `${payDate}T09:00:00.000Z`);
    };
    if (today >= `${year}-05-15`) bonus('mid-year', `${year}-05-15`, true);
    if (today >= `${year}-11-01`) bonus('year-end', `${year}-11-15`, false);
  }

  // ----- A faculty member's teaching load (PL-047): Maria's classes this term at every campus, plus
  // consultation hours. Set after the runs above, so finished payslips stay as they were computed.
  const maria = byName('Maria');
  const mariaAccount = userByName('teacher.demo');
  if (maria && mariaAccount) {
    const blocks = [];
    for (const sec of data.sections.filter((x) => x.teacherId === mariaAccount.id && x.termId === data.settings.currentTermId && x.status !== 'cancelled')) {
      const course = data.courses.find((c) => c.id === sec.courseId);
      const where = sec.campusId !== main.id ? ` · ${data.campuses.find((c) => c.id === sec.campusId)?.name || ''}` : '';
      for (const m of sec.meetings || []) blocks.push({ day: Number(m.day), start: m.start, end: m.end, label: `${course?.code || 'Class'} ${sec.name}${sec.room ? ` · ${sec.room}` : ''}${where}` });
    }
    blocks.push({ day: 2, start: '13:00', end: '15:00', label: 'Consultation' }, { day: 4, start: '13:00', end: '15:00', label: 'Consultation' });
    maria.teachingLoad = { blocks: blocks.sort((a, b) => a.day - b.day || a.start.localeCompare(b.start)), source: 'academic', termId: data.settings.currentTermId, termName: data.terms.find((t) => t.id === data.settings.currentTermId)?.name || '', updatedAt: `${today}T01:00:00.000Z`, updatedBy: 'Josefina Dimaculangan' };
  }
}

// A payroll run and the leave balances look at each attendance record a few times, not once for every
// employee and leave type: with a year of attendance for 500 people that was 5 to 8 seconds, and the server
// answers nobody else meanwhile. Counted, not timed, so a slow machine does not fail it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, seed } from './support.js';
import { computeRun } from '../server/hris.js';

test('payroll and leave balances read each attendance record a few times, however many employees there are', async () => {
  const env = setup();
  const f = await seed(env);
  const first = await f.admin.post('/api/hris/employees', { firstName: 'Nora', lastName: 'Staff', gender: 'Female', hireDate: '2020-01-06', payType: 'monthly', rate: 26100, position: 'Clerk', department: 'Registrar' });
  const d = env.db.data;
  const made = d.employees.find((e) => e.id === first.id);
  const N = 40;
  for (let i = 1; i < N; i++) d.employees.push({ ...structuredClone(made), id: `E${i}`, employeeNo: `Z${i}`, lastName: `L${String(i).padStart(3, '0')}` });
  const ids = d.employees.map((e) => e.id);
  const vl = d.leaveTypes.find((t) => t.id === d.hrSettings.gov.vacationLeaveId) || d.leaveTypes[0];
  let reads = 0;
  const entry = (e) => Object.defineProperty(e, 'employeeId', { enumerable: true, get: ((id) => () => (reads++, id))(e.employeeId) });
  for (const id of ids) {
    for (let day = 3; day <= 14; day++) {
      const date = `2026-08-${String(day).padStart(2, '0')}`;
      const n = ids.indexOf(id);
      d.timeEntries.push(entry(day === 3 && n % 2 ? { id: `${date}${id}`, employeeId: id, date, type: 'leave', leaveTypeId: vl.id } : { id: `${date}${id}`, employeeId: id, date, type: 'work', timeIn: '08:00', timeOut: '17:00' }));
    }
  }
  const total = d.timeEntries.length;
  const run = (system) => ({ id: 'r', system, campusId: made.campusId, periodStart: '2026-08-01', periodEnd: '2026-08-15', payDate: '2026-08-15', employeeIds: ids, payslips: [] });
  for (const system of ['government', 'private']) {
    reads = 0;
    const r = run(system);
    computeRun(d, r, '2026-08-15');
    assert.equal(r.payslips.length, N);
    assert.ok(r.payslips.every((p) => p.netPay > 0));
    assert.ok(reads <= total * 5, `${system}: ${reads} reads of ${total} records`);
  }
  reads = 0;
  const rows = await f.admin.get('/api/hris/leave-balances?year=2026');
  assert.equal(rows.length, N);
  assert.equal(rows.filter((x) => x.balances.find((b) => b.leaveTypeId === vl.id).used === 1).length, N / 2, 'each person\'s own leave');
  assert.ok(reads <= total * 5, `leave balances: ${reads} reads of ${total} records`);
});

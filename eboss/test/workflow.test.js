import test from 'node:test';
import assert from 'node:assert/strict';
import { workingDays, addWorkingDays, readClock, startClock, stopClock } from '../shared/workflow.js';

test('weekends and holidays are not working days', () => {
  assert.equal(workingDays('2026-04-02', '2026-04-10', ['2026-04-09']), 5); // Thu to Fri of the next week, less the 9th
  assert.equal(addWorkingDays('2026-04-08', 1, ['2026-04-09']), '2026-04-10');
  assert.equal(addWorkingDays('2026-04-10', 1), '2026-04-13');
});
test('the clock stops while the application is with the applicant', () => {
  const c = { limit: 3, extended: 0, runs: [] };
  startClock(c, '2026-03-02'); // Monday
  stopClock(c, '2026-03-03');
  assert.equal(readClock(c, '2026-03-20').used, 1);
  startClock(c, '2026-03-23');
  assert.equal(readClock(c, '2026-03-24').used, 2);
  assert.equal(readClock(c, '2026-03-25').level, 'due');
  assert.equal(readClock(c, '2026-03-25').left, 0);
  assert.equal(readClock(c, '2026-03-26').level, 'late');
});

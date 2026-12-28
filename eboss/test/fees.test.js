import test from 'node:test';
import assert from 'node:assert/strict';
import { assess, monthsLate } from '../shared/fees.js';

const tax = (category, gross, essential = false) => assess({ type: 'renewal', lines: [{ category, gross, essential }], today: '2026-01-10', year: 2026 }).items.filter((i) => i.kind === 'tax').reduce((s, i) => s + i.amount, 0);
test('retailers pay 2% of the first 400,000 and 1% of the rest', () => {
  assert.equal(tax('retailer', 400000), 8000);
  assert.equal(tax('retailer', 1000000), 14000);
  assert.equal(tax('retailer', 50000), 0); // left to the barangay
});
test('graduated tables are read by "less than", and past the last row the rate applies', () => {
  assert.equal(tax('manufacturer', 9999), 165);
  assert.equal(tax('manufacturer', 10000), 220);
  assert.equal(tax('manufacturer', 10000000), 37500);
  assert.equal(tax('wholesaler', 2000000), 10000);
  assert.equal(tax('contractor', 1999999), 11500);
});
test('essential goods pay half', () => assert.equal(tax('retailer', 400000, true), 4000));
test('lines at one rate are added up first; lines at different rates are not', () => {
  const two = assess({ type: 'renewal', lines: [{ category: 'retailer', gross: 300000 }, { category: 'retailer', gross: 300000 }, { category: 'bank', gross: 100000 }], today: '2026-01-10', year: 2026 });
  assert.deepEqual(two.items.filter((i) => i.kind === 'tax').map((i) => i.amount), [10000, 500]);
});
test('a late renewal pays 25%, then 2% a month on what is unpaid with the surcharge, up to 36 months', () => {
  assert.equal(monthsLate('2026-01-20', '2026-01-20'), 0);
  assert.equal(monthsLate('2026-01-20', '2026-01-21'), 1);
  assert.equal(monthsLate('2026-01-20', '2026-02-20'), 1);
  assert.equal(monthsLate('2026-01-20', '2026-02-21'), 2);
  const at = (today) => assess({ type: 'renewal', lines: [{ category: 'retailer', gross: 400000 }], today, year: 2026 });
  const base = 8000 + 500 + 200 + 300 + 150; // the BFP and barangay shares carry no municipal penalty
  const late = at('2026-02-21');
  assert.equal(late.items.find((i) => i.id === 'surcharge').amount, base * 0.25);
  assert.equal(late.items.find((i) => i.id === 'interest').amount, base * 1.25 * 0.04);
  assert.equal(at('2031-01-01').items.find((i) => i.id === 'interest').amount, base * 1.25 * 0.72);
});
test('a business that closes pays only what this year\'s tax falls short', () => {
  const r = assess({ type: 'retirement', lines: [{ category: 'retailer', gross: 400000 }], today: '2026-06-01', year: 2026, taxPaid: 5000 });
  assert.equal(r.total, 3000 + 100);
  assert.equal(assess({ type: 'retirement', lines: [{ category: 'retailer', gross: 400000 }], today: '2026-06-01', year: 2026, taxPaid: 9000 }).total, 100);
});

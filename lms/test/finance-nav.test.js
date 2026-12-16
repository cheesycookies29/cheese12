// The Finance sidebar (public/js/finance/nav.js) arranges the screens by office: "Your work" first,
// the other groups folded. Arranging never takes a screen away: whatever a person's permissions,
// every screen they may open is in the sidebar, once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROLES } from '../shared/roles.js';
import { financeNav, officeNav, officeScreens, employeeNav } from '../public/js/finance/nav.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OFFICE = ['finance.accounts', 'finance.budget', 'finance.disburse', 'finance.collect', 'finance.procure', 'finance.inventory', 'finance.property', 'finance.approve', 'finance.settings', 'finance.cardfile'];
const OTHER = ['academic.fees', 'academic.fees.approve', 'academic.holds'];
const canOf = (list) => (p) => list.includes(p);
const hrefs = (nav) => nav.filter((n) => n.href).map((n) => n.href);
const group = (nav, heading) => {
  const at = nav.findIndex((n) => n.heading === heading);
  if (at < 0) return [];
  const end = nav.findIndex((n, i) => i > at && n.heading);
  return nav.slice(at + 1, end < 0 ? nav.length : end).map((n) => n.label);
};

test('the Finance sidebar never hides a screen the permissions allow, whatever the mix of permissions', () => {
  const all = [...OFFICE, ...OTHER];
  for (let mask = 0; mask < 1 << all.length; mask++) {
    const perms = ['finance.view', ...all.filter((_, i) => mask & (1 << i))];
    const can = canOf(perms);
    const nav = officeNav(can);
    const shown = hrefs(nav);
    const allowed = [...officeScreens(can).map((s) => s.href), '/me', '/forms'];
    assert.deepEqual([...shown].sort(), [...allowed].sort(), `with ${perms.join(', ')}`);
    assert.equal(new Set(shown).size, shown.length, `a screen is listed twice with ${perms.join(', ')}`);
    // No empty group, and each folding group has its own key.
    nav.forEach((n, i) => n.heading && assert.ok(nav[i + 1]?.href, `"${n.heading}" is empty with ${perms.join(', ')}`));
    const folds = nav.filter((n) => n.fold).map((n) => n.fold);
    assert.equal(new Set(folds).size, folds.length);
  }
});

test('every sidebar screen has a page, and a screen with its own rule in the sidebar has the same rule on its page', () => {
  const app = fs.readFileSync(path.join(ROOT, 'public', 'js', 'finance', 'app.js'), 'utf8');
  const routes = new Map([...app.matchAll(/^\s*\['(\/[^']*)',\s*([^\n]*)\],?/gm)].map((m) => [m[1], m[2]]));
  const everything = canOf(['finance.view', ...OFFICE, ...OTHER]);
  const nothing = canOf(['finance.view']);
  const open = new Set(officeScreens(nothing).map((s) => s.href));
  for (const s of officeScreens(everything)) {
    assert.ok(routes.has(s.href), `${s.href} (${s.label}) has no page in app.js`);
    // A screen every office may open is guarded by `staff` or `employee`; one that is not, by its own rule.
    const guardedByOwnRule = !/,\s*(staff|employee)$/.test(routes.get(s.href).trim());
    assert.equal(guardedByOwnRule, !open.has(s.href), `${s.href}: the sidebar's rule and the page's rule differ`);
  }
  for (const n of [...employeeNav(everything), ...financeNav({ can: everything, student: true })]) if (n.href) assert.ok(routes.has(n.href), `${n.href} has no page`);
});

test('each finance office finds its own screens first, under "Your work"', () => {
  const navOf = (role) => officeNav(canOf(ROLES[role].permissions));
  const roleWith = (p) => Object.keys(ROLES).find((r) => ROLES[r].permissions.includes(p) && ROLES[r].permissions.includes('finance.view') && r !== 'admin' && ROLES[r].permissions.filter((x) => x.startsWith('finance.')).length < 6);
  const cashier = navOf(roleWith('finance.collect'));
  assert.equal(cashier[0].heading, 'Your work');
  const cashierWork = group(cashier, 'Your work');
  for (const l of ['Dashboard', 'Find a document', 'Document tracking', 'Obligations', 'Disbursement vouchers', 'LDDAP-ADA', 'Cash advances', 'Taxes withheld', 'Orders of payment', 'Official receipts', 'Collections & deposits', 'Accountable forms']) assert.ok(cashierWork.includes(l), `cashier: ${l}`);
  for (const l of ['Journal entries', 'Stock', 'Property', 'Budget & allotments', 'PPMP']) assert.ok(!cashierWork.includes(l), `cashier: ${l} is another office's`);
  assert.ok(group(cashier, 'Accounts').includes('Journal entries'), 'still in the sidebar, in its (folded) group');
  assert.ok(cashier.find((n) => n.heading === 'Accounts').fold, 'the other groups fold');
  assert.ok(!cashier.some((n) => n.label === 'Finance settings'), 'no settings for the cashier');
  assert.deepEqual(group(cashier, 'Setup'), ['Finance audit log']);

  const supply = group(navOf(roleWith('finance.inventory')), 'Your work');
  for (const l of ['PPMP', 'Annual procurement plan', 'CSE price list', 'Purchase requests', 'Quotations (RFQ)', 'Purchase orders', 'Requisitions', 'Stock', 'Inventory reports', 'Property', 'Depreciation', 'Property reports', 'Disposals (IIRUSP)']) assert.ok(supply.includes(l), `supply officer: ${l}`);
  assert.ok(!supply.includes('Official receipts'));

  const budget = group(navOf(roleWith('finance.budget')), 'Your work');
  for (const l of ['Budget & allotments', 'Obligations', 'Budget reports', 'Plan vs budget', 'Realignments', 'Revenue monitoring']) assert.ok(budget.includes(l), `budget officer: ${l}`);

  const accountant = navOf(roleWith('finance.accounts'));
  for (const l of ['Journal entries', 'Trial balance', 'Financial statements', 'Bank reconciliation', 'Disbursement vouchers', 'Cash advances', 'Fee schedules', 'Student holds', 'Finance settings', 'Finance audit log']) assert.ok(group(accountant, 'Your work').includes(l), `accountant: ${l}`);

  // The approving officer: every screen that can carry one of their badges is under "Your work".
  const approver = navOf(roleWith('finance.approve'));
  for (const l of ['Realignments', 'PPMP', 'Annual procurement plan', 'Purchase requests', 'Quotations (RFQ)', 'Purchase orders', 'Property', 'Disposals (IIRUSP)', 'Disbursement vouchers']) assert.ok(group(approver, 'Your work').includes(l), `approving officer: ${l}`);
  assert.ok(group(approver, 'Your work').length <= 14, 'a short list');

  // An administrator holds every office: the whole system in its groups, no "Your work".
  const admin = officeNav(() => true);
  assert.ok(!admin.some((n) => n.heading === 'Your work'));
  assert.deepEqual(group(admin, 'Finance'), ['Dashboard', 'Find a document', 'Document tracking', 'Card file']);
  assert.equal(hrefs(admin).length, officeScreens(() => true).length + 2);

  // An employee who is not a finance office, and a student.
  const employee = financeNav({ can: canOf([]) });
  assert.deepEqual(employee.filter((n) => n.heading).map((n) => n.heading), ['Your work', 'Me']);
  assert.deepEqual(hrefs(employee), ['/me/requests', '/ppmp', '/me', '/forms']);
  assert.ok(hrefs(financeNav({ can: canOf(['academic.holds']) })).includes('/holds'));
  assert.deepEqual(hrefs(financeNav({ can: canOf([]), student: true })), ['/me', '/forms']);
});

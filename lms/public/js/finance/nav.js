// The Finance sidebar. Every finance office can open every screen (most of them to look), so the
// sidebar is arranged by what the signed-in person does there:
//   - "Your work" comes first: the dashboard, the search, and the screens their office acts on
//     (the permissions in `for`).
//   - The other screens stay in their groups below, folded until opened (the shell remembers which
//     groups each person keeps open). Nothing is taken away: a screen a person may open is always
//     in the sidebar, once.
//   - A person who holds most of the offices at once (an administrator) has no "Your work": the
//     groups are the whole system, as it is organised.
// No browser code here (test/finance-nav.test.js reads it): `can` says what the person may do.
const ACC = 'finance.accounts';
const BUD = 'finance.budget';
const DIS = 'finance.disburse';
const COL = 'finance.collect';
const PRO = 'finance.procure';
const INV = 'finance.inventory';
const PPT = 'finance.property';
const APP = 'finance.approve';
const SET = 'finance.settings';
// The offices: holding three or more of them is holding the whole system.
const OFFICES = [[ACC], [BUD], [DIS, COL], [PRO, INV, PPT], [APP]];

const feeStaff = (can) => can('academic.fees') || can('academic.fees.approve');

// Each page has one name, used in the sidebar, its title and its breadcrumb.
//   for: the permissions of the offices that act on the screen ('*': every office);
//   needs: who may open it at all (the same rule as its route in app.js; none: every finance office).
const GROUPS = [
  { heading: 'Finance', items: [
    { href: '/dashboard', label: 'Dashboard', icon: 'chart', for: '*' },
    { href: '/find', label: 'Find a document', icon: 'search', for: '*' },
    { href: '/tracking', label: 'Document tracking', icon: 'clock', badge: 'tracking', for: '*' },
    { href: '/cards', label: 'Card file', icon: 'users', for: '*' },
  ] },
  { heading: 'Accounts', fold: 'accounts', items: [
    { href: '/journals', label: 'Journal entries', icon: 'book', badge: 'journals', for: [ACC] },
    { href: '/ledger', label: 'Ledgers', icon: 'table', for: [ACC] },
    { href: '/trial-balance', label: 'Trial balance', icon: 'scale', for: [ACC] },
    { href: '/statements', label: 'Financial statements', icon: 'file', for: [ACC] },
    { href: '/bank-recon', label: 'Bank reconciliation', icon: 'bank', for: [ACC] },
    { href: '/chart', label: 'Chart of accounts', icon: 'layers', for: [ACC, SET] },
  ] },
  { heading: 'Budget', fold: 'budget', items: [
    { href: '/budget', label: 'Budget & allotments', icon: 'wallet', for: [BUD] },
    { href: '/obligations', label: 'Obligations', icon: 'clipboard', badge: 'ors', for: [BUD, DIS] }, // the cashier prepares vouchers from them
    { href: '/budget-reports', label: 'Budget reports', icon: 'chart', for: [BUD] },
    { href: '/plan-budget', label: 'Plan vs budget', icon: 'scale', for: [BUD] },
    { href: '/realignments', label: 'Realignments', icon: 'layers', badge: 'realignments', for: [BUD, APP] },
  ] },
  { heading: 'Procurement planning', fold: 'planning', items: [
    { href: '/ppmp', label: 'PPMP', icon: 'clipboard', badge: 'ppmps', for: [PRO, APP] },
    { href: '/app-plan', label: 'Annual procurement plan', icon: 'file', badge: 'apps', for: [PRO, APP] },
    { href: '/price-list', label: 'CSE price list', icon: 'table', for: [PRO] },
  ] },
  { heading: 'Inventory', fold: 'inventory', items: [
    { href: '/prs', label: 'Purchase requests', icon: 'cart', badge: 'prs', for: [PRO, APP] },
    { href: '/rfqs', label: 'Quotations (RFQ)', icon: 'mail', badge: 'rfqs', also: ['/abstracts'], for: [PRO, APP] },
    { href: '/pos', label: 'Purchase orders', icon: 'truck', badge: 'pos', for: [PRO, INV, APP] },
    { href: '/ris', label: 'Requisitions', icon: 'inbox', badge: 'ris', for: [INV] },
    { href: '/items', label: 'Stock', icon: 'box', for: [INV, PRO] },
    { href: '/inventory-reports', label: 'Inventory reports', icon: 'clipboard', for: [INV] },
  ] },
  { heading: 'Property', fold: 'property', items: [
    { href: '/property', label: 'Property', icon: 'building', for: [PPT, APP] },
    { href: '/depreciation', label: 'Depreciation', icon: 'down', for: [PPT] },
    { href: '/property-reports', label: 'Property reports', icon: 'clipboard', for: [PPT] },
    { href: '/iirusps', label: 'Disposals (IIRUSP)', icon: 'trash', for: [PPT, APP] },
  ] },
  { heading: 'Disbursement', fold: 'disbursement', items: [
    { href: '/dvs', label: 'Disbursement vouchers', icon: 'file', badge: 'dvs', for: [DIS, ACC, APP] },
    { href: '/lddap', label: 'LDDAP-ADA', icon: 'bank', for: [DIS] },
    { href: '/unreleased-checks', label: 'Unreleased checks', icon: 'clock', for: [DIS] },
    { href: '/cash-reports', label: 'Cash reports', icon: 'table', for: [DIS, ACC] },
    { href: '/advances', label: 'Cash advances', icon: 'coins', badge: 'advances', for: [DIS, ACC] },
    { href: '/taxes', label: 'Taxes withheld', icon: 'percent', for: [DIS, ACC] },
  ] },
  { heading: 'Revenue', fold: 'revenue', items: [
    { href: '/orders', label: 'Orders of payment', icon: 'clipboard', badge: 'orders', for: [COL] },
    { href: '/receipts', label: 'Official receipts', icon: 'receipt', for: [COL] },
    { href: '/rcds', label: 'Collections & deposits', icon: 'bank', badge: 'rcds', for: [COL] },
    { href: '/booklets', label: 'Accountable forms', icon: 'book', for: [COL] },
    { href: '/revenue', label: 'Revenue monitoring', icon: 'chart', for: [COL, BUD] },
    { href: '/fee-schedules', label: 'Fee schedules', icon: 'table', badge: 'feeSchedules', for: ['academic.fees', 'academic.fees.approve'], needs: feeStaff },
    { href: '/holds', label: 'Student holds', icon: 'lock', for: ['academic.holds'], needs: (can) => can('academic.holds') },
  ] },
  { heading: 'Setup', fold: 'setup', items: [
    { href: '/control', label: 'Finance settings', icon: 'settings', for: [SET, ACC], needs: (can) => can(SET) || can(ACC) },
    { href: '/audit', label: 'Finance audit log', icon: 'shield', for: [SET, ACC] },
  ] },
];
const ME = [
  { heading: 'Me' },
  { href: '/me', label: 'My accountabilities', icon: 'user', exact: true },
  { href: '/forms', label: 'Forms & downloads', icon: 'download' },
];

const clean = ({ for: _for, needs: _needs, ...item }) => item;
const opens = (can) => (item) => !item.needs || item.needs(can);

// Every sidebar screen a finance office with these permissions may open (whatever the arrangement).
export const officeScreens = (can) => GROUPS.flatMap((g) => g.items).filter(opens(can)).map(clean);

// A finance office's sidebar.
export function officeNav(can) {
  const groups = GROUPS.map((g) => ({ ...g, items: g.items.filter(opens(can)) })).filter((g) => g.items.length);
  const whole = OFFICES.filter((o) => o.some(can)).length >= 3;
  const mine = (item) => !whole && (item.for === '*' || item.for.some(can));
  const out = [];
  if (!whole) out.push({ heading: 'Your work' }, ...groups.flatMap((g) => g.items.filter(mine)).map(clean));
  for (const g of groups) {
    const rest = g.items.filter((i) => !mine(i));
    if (rest.length) out.push(g.fold ? { heading: g.heading, fold: g.fold } : { heading: g.heading }, ...rest.map(clean));
  }
  return [...out, ...ME];
}

// An employee who is not a finance office: their requests and their office's plan, then their own record.
export function employeeNav(can) {
  return [
    { heading: 'Your work' },
    { href: '/me/requests', label: 'Supply & purchase requests', icon: 'cart', also: ['/ris', '/prs'] },
    { href: '/ppmp', label: 'PPMP', icon: 'clipboard', also: ['/price-list'] },
    can('academic.holds') && { href: '/holds', label: 'Student holds', icon: 'lock' }, // an office given "Holds on students" (the library…)
    { heading: 'Me' },
    { href: '/me', label: 'My accountabilities', icon: 'shield', exact: true },
    { href: '/forms', label: 'Forms & downloads', icon: 'download' },
  ].filter(Boolean);
}

export const studentNav = () => [{ heading: 'Finance' }, { href: '/me', label: 'My payments', icon: 'receipt' }, { href: '/forms', label: 'Forms & downloads', icon: 'download' }];

// Who gets which sidebar: a student, an employee, or a finance office ('finance.view').
export function financeNav({ can, student = false }) {
  if (student) return studentNav();
  return can('finance.view') ? officeNav(can) : employeeNav(can);
}

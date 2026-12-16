// ATLAS Finance (/finance/): government accounting for the school, per COA (Government Accounting
// Manual, Revised Chart of Accounts), DBM (budget execution, ORS/BURS) and BIR (withholding on
// government money payments). Modules: Card file, Accounts, Budget, Inventory, Property,
// Disbursement, Revenue and the Control panel; self-service for employees and students.
import { startApp, authScreen } from '../shell.js';
import { systemRoutes, systemNav } from '../system/index.js';
import { html } from '../ui.js';
import { api } from '../api.js';
import { fin, can, isStaff, isStudent, improveAccess } from './state.js';
import { dashboardView, findView } from './views/dashboard.js';
import { cardListView, cardView } from './views/cards.js';
import { journalListView, journalFormView, journalView, ledgerView, trialBalanceView, statementsView, chartView, bankReconView } from './views/accounts.js';
import { budgetView, obligationListView, obligationFormView, obligationView, budgetReportsView } from './views/budget.js';
import { itemListView, stockCardView, prListView, prView, poListView, poFormView, poView, risListView, risView, inventoryReportsView } from './views/inventory.js';
import { propertyListView, propertyView, depreciationView, propertyReportsView } from './views/property.js';
import { iiruspListView, iiruspView } from './views/semi.js';
import { dvListView, dvFormView, dvView, lddapView, advancesView, taxesView, unreleasedChecksView } from './views/disbursement.js';
import { receiptListView, rcdListView, rcdView, bookletsView, revenueView } from './views/revenue.js';
import { cashReportsView } from './views/cash-reports.js';
import { ordersView, orderView } from './views/orders.js';
import { holdsView } from './views/holds.js';
import { feeSchedulesView, feeScheduleView } from '../fees/schedules.js';
import { controlView, auditView } from './views/control.js';
import { myView, myRequestsView } from './views/self.js';
import { printView } from './views/print.js';
import { priceListView, ppmpListView, ppmpView, appListView, appView, planBudgetView, realignmentsView, realignmentView } from './views/planning.js';
import { trackingView, folderView } from './views/routing.js';
import { formsView } from '../forms.js';
import { rfqListView, rfqFormView, rfqView, abstractView } from './views/rfq.js';
import { brandHome, brandProduct } from '../brand.js';

const perm = (p) => () => can(p);
const staff = () => isStaff();
const employee = () => !isStudent();
const feeStaff = () => can('academic.fees') || can('academic.fees.approve');

const routes = [
  ['/dashboard', dashboardView, staff],
  ['/find', findView, staff],
  ['/cards', cardListView, staff],
  ['/cards/:id', cardView, staff],
  ['/journals', journalListView, staff],
  ['/journals/new', journalFormView, perm('finance.accounts')],
  ['/journals/:id', journalView, staff],
  ['/ledger', ledgerView, staff],
  ['/ledger/:code', ledgerView, staff],
  ['/trial-balance', trialBalanceView, staff],
  ['/statements', statementsView, staff],
  ['/chart', chartView, staff],
  ['/bank-recon', bankReconView, staff],
  ['/budget', budgetView, staff],
  ['/obligations', obligationListView, staff],
  ['/obligations/new', obligationFormView, staff],
  ['/obligations/:id', obligationView, staff],
  ['/budget-reports', budgetReportsView, staff],
  ['/plan-budget', planBudgetView, staff],
  ['/realignments', realignmentsView, staff],
  ['/realignments/:id', realignmentView, staff],
  ['/ppmp', ppmpListView, employee],
  ['/ppmp/:id', ppmpView, employee],
  ['/app-plan', appListView, employee],
  ['/app-plan/:id', appView, employee],
  ['/price-list', priceListView, employee],
  ['/items', itemListView, staff],
  ['/items/:id', stockCardView, staff],
  ['/prs', prListView, employee],
  ['/prs/:id', prView, employee],
  ['/rfqs', rfqListView, staff],
  ['/rfqs/new', rfqFormView, perm('finance.procure')],
  ['/rfqs/:id', rfqView, staff],
  ['/abstracts/:id', abstractView, staff],
  ['/pos', poListView, staff],
  ['/pos/new', poFormView, perm('finance.procure')],
  ['/pos/:id', poView, staff],
  ['/ris', risListView, employee],
  ['/ris/:id', risView, employee],
  ['/inventory-reports', inventoryReportsView, staff],
  ['/property', propertyListView, staff],
  ['/property/:id', propertyView, staff],
  ['/depreciation', depreciationView, staff],
  ['/property-reports', propertyReportsView, staff],
  ['/iirusps', iiruspListView, staff],
  ['/iirusps/:id', iiruspView, staff],
  ['/dvs', dvListView, staff],
  ['/dvs/new', dvFormView, perm('finance.disburse')],
  ['/dvs/:id', dvView, staff],
  ['/lddap', lddapView, staff],
  ['/unreleased-checks', unreleasedChecksView, staff],
  ['/cash-reports', cashReportsView, staff],
  ['/advances', advancesView, staff],
  ['/taxes', taxesView, staff],
  ['/receipts', receiptListView, staff],
  ['/rcds', rcdListView, staff],
  ['/rcds/:id', rcdView, staff],
  ['/booklets', bookletsView, staff],
  ['/revenue', revenueView, staff],
  ['/orders', ordersView, staff],
  ['/orders/:id', orderView, staff],
  ['/holds', holdsView, () => can('academic.holds')],
  ['/fee-schedules', feeSchedulesView, () => feeStaff()],
  ['/fee-schedules/:id', feeScheduleView, () => feeStaff()],
  ['/control', controlView, () => can('finance.settings') || can('finance.accounts')],
  ['/audit', auditView, staff],
  ['/me', myView],
  ['/me/requests', myRequestsView, employee],
  ['/print/:kind/:id', printView],
  ['/tracking', trackingView, staff], // document routing (PL-55)
  ['/folder/:kind/:id', folderView, employee], // an IAR's or a liquidation's routing and files (PL-117)
  ['/forms', (el) => formsView(el, 'fmis')], // Forms & downloads (Document circulation)
  ...systemRoutes(),
];

function nav() {
  if (isStudent()) return [{ heading: 'Finance' }, { href: '/me', label: 'My payments', icon: 'receipt' }, { href: '/forms', label: 'Forms & downloads', icon: 'download' }];
  if (!isStaff()) {
    return [
      { heading: 'Self-service' },
      { href: '/me', label: 'My accountabilities', icon: 'shield', exact: true },
      { href: '/me/requests', label: 'Supply & purchase requests', icon: 'cart', also: ['/ris', '/prs'] },
      { href: '/ppmp', label: 'PPMP', icon: 'clipboard', also: ['/app-plan', '/price-list'] },
      can('academic.holds') && { href: '/holds', label: 'Student holds', icon: 'lock' }, // an office given "Holds on students" (the library…)
      { href: '/forms', label: 'Forms & downloads', icon: 'download' },
      ...systemNav(),
    ].filter(Boolean);
  }
  // Each page has one name, used in the sidebar, its title and its breadcrumb.
  return [
    { heading: 'Finance' },
    { href: '/dashboard', label: 'Dashboard', icon: 'chart' },
    { href: '/find', label: 'Find a document', icon: 'search' },
    { href: '/tracking', label: 'Document tracking', icon: 'clock', badge: 'tracking' },
    { href: '/cards', label: 'Card file', icon: 'users' },
    { heading: 'Accounts' },
    { href: '/journals', label: 'Journal entries', icon: 'book', badge: 'journals' },
    { href: '/ledger', label: 'Ledgers', icon: 'table' },
    { href: '/trial-balance', label: 'Trial balance', icon: 'scale' },
    { href: '/statements', label: 'Financial statements', icon: 'file' },
    { href: '/bank-recon', label: 'Bank reconciliation', icon: 'bank' },
    { href: '/chart', label: 'Chart of accounts', icon: 'layers' },
    { heading: 'Budget' },
    { href: '/budget', label: 'Budget & allotments', icon: 'wallet' },
    { href: '/obligations', label: 'Obligations', icon: 'clipboard', badge: 'ors' },
    { href: '/budget-reports', label: 'Budget reports', icon: 'chart' },
    { href: '/plan-budget', label: 'Plan vs budget', icon: 'scale' },
    { href: '/realignments', label: 'Realignments', icon: 'layers', badge: 'realignments' },
    { heading: 'Procurement planning' },
    { href: '/ppmp', label: 'PPMP', icon: 'clipboard', badge: 'ppmps' },
    { href: '/app-plan', label: 'Annual procurement plan', icon: 'file', badge: 'apps' },
    { href: '/price-list', label: 'CSE price list', icon: 'table' },
    { heading: 'Inventory' },
    { href: '/prs', label: 'Purchase requests', icon: 'cart', badge: 'prs' },
    { href: '/rfqs', label: 'Quotations (RFQ)', icon: 'mail', badge: 'rfqs', also: ['/abstracts'] },
    { href: '/pos', label: 'Purchase orders', icon: 'truck', badge: 'pos' },
    { href: '/ris', label: 'Requisitions', icon: 'inbox', badge: 'ris' },
    { href: '/items', label: 'Stock', icon: 'box' },
    { href: '/inventory-reports', label: 'Inventory reports', icon: 'clipboard' },
    { heading: 'Property' },
    { href: '/property', label: 'Property', icon: 'building' },
    { href: '/depreciation', label: 'Depreciation', icon: 'down' },
    { href: '/property-reports', label: 'Property reports', icon: 'clipboard' },
    { href: '/iirusps', label: 'Disposals (IIRUSP)', icon: 'trash' },
    { heading: 'Disbursement' },
    { href: '/dvs', label: 'Disbursement vouchers', icon: 'file', badge: 'dvs' },
    { href: '/lddap', label: 'LDDAP-ADA', icon: 'bank' },
    { href: '/unreleased-checks', label: 'Unreleased checks', icon: 'clock' },
    { href: '/cash-reports', label: 'Cash reports', icon: 'table' },
    { href: '/advances', label: 'Cash advances', icon: 'coins', badge: 'advances' },
    { href: '/taxes', label: 'Taxes withheld', icon: 'percent' },
    { heading: 'Revenue' },
    { href: '/orders', label: 'Orders of payment', icon: 'clipboard', badge: 'orders' },
    { href: '/receipts', label: 'Official receipts', icon: 'receipt' },
    { href: '/rcds', label: 'Collections & deposits', icon: 'bank', badge: 'rcds' },
    { href: '/booklets', label: 'Accountable forms', icon: 'book' },
    { href: '/revenue', label: 'Revenue monitoring', icon: 'chart' },
    feeStaff() && { href: '/fee-schedules', label: 'Fee schedules', icon: 'table', badge: 'feeSchedules' },
    can('academic.holds') && { href: '/holds', label: 'Student holds', icon: 'lock' },
    { heading: 'Control panel' },
    (can('finance.settings') || can('finance.accounts')) && { href: '/control', label: 'Control panel', icon: 'settings' },
    { href: '/audit', label: 'Audit trail', icon: 'shield' },
    { heading: 'Me' },
    { href: '/me', label: 'My accountabilities', icon: 'user', exact: true },
    { href: '/forms', label: 'Forms & downloads', icon: 'download' },
    ...systemNav(),
  ].filter(Boolean);
}

const home = () => (isStaff() ? '/dashboard' : '/me');

function signedOutView(el, { status }) {
  if (status.deniedUser) {
    return authScreen(el, {}, html`<div class="auth-card"><h2>Finance is for the school</h2>
      <p class="muted">You are signed in as ${status.deniedUser.name}. ${brandProduct('Finance')} is for the school's employees and students. Your systems are on the ${brandHome()} page.</p>
      <a class="btn primary block" href="/">Back to ${brandHome()}</a></div>`);
  }
  location.replace(`/?next=${encodeURIComponent('/finance/')}`);
}

let dash = null;
const dashboard = async () => {
  if (!dash || Date.now() - dash.at > 4000) dash = { at: Date.now(), d: await api.get('/api/finance/dashboard') };
  return dash.d;
};
const q = async (k) => (isStaff() ? (await dashboard()).queue[k] : 0);

startApp({
  side: 'finance',
  authBase: '/api/finance/auth',
  product: 'Finance',
  routes,
  nav,
  home,
  signedOutView,
  passwordView: () => location.replace(`/?next=${encodeURIComponent('/finance/')}`),
  async onSignedIn() {
    await fin.refreshSettings();
  },
  badges: {
    journals: async () => (can('finance.accounts') ? q('draftJournals') : 0),
    ors: async () => (can('finance.budget') ? q('orsToObligate') : 0),
    prs: async () => (can('finance.approve') ? q('prToApprove') : 0),
    ppmps: async () => (can('finance.approve') ? (await api.get('/api/finance/ppmps?status=submitted')).length : 0),
    apps: async () => (can('finance.approve') ? ((await api.get('/api/finance/apps')).openId ? 1 : 0) : can('finance.procure') ? (await api.get('/api/finance/apps')).pending.length : 0),
    realignments: async () => (can('finance.approve') ? (await api.get('/api/finance/realignments?status=submitted')).list.length : 0),
    pos: async () => (can('finance.approve') ? q('poToApprove') : 0),
    rfqs: async () => (can('finance.approve') ? await q('abstractsToApprove') : 0) + (can('finance.procure') ? await q('rfqsToCompare') : 0),
    ris: async () => (can('finance.inventory') ? q('risToIssue') : 0),
    dvs: async () => (can('finance.accounts') ? await q('dvToCertify') : 0) + (can('finance.approve') ? await q('dvToApprove') : 0) + (can('finance.disburse') ? await q('dvToPay') : 0),
    advances: async () => q('advancesOverdue'),
    tracking: async () => (can('finance.view') ? (await api.get('/api/finance/tracking')).toReceive.length : 0), // documents sent to your office, not yet received
    rcds: async () => (can('finance.collect') ? q('undeposited') : 0),
    orders: async () => (can('finance.collect') ? (await api.get('/api/finance/orders-of-payment?status=open')).rows.length : 0),
    feeSchedules: async () => (can('academic.fees.approve') ? (await api.get('/api/fees/schedules?status=submitted')).length : 0),
  },
});

// Every page and dialog: names for unlabelled controls, keyboard access to scrolling tables.
let pending = 0;
new MutationObserver(() => {
  cancelAnimationFrame(pending);
  pending = requestAnimationFrame(() => improveAccess(document));
}).observe(document.body, { childList: true, subtree: true });

// Print buttons (data-window-print): the Content Security Policy blocks inline onclick handlers.
document.addEventListener('click', (e) => {
  if (e.target.closest?.('[data-window-print]')) window.print();
});

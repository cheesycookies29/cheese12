// ATLAS Finance (/finance/): government accounting for the school, per COA (Government Accounting
// Manual, Revised Chart of Accounts), DBM (budget execution, ORS/BURS) and BIR (withholding on
// government money payments). Modules: Card file, Accounts, Budget, Inventory, Property,
// Disbursement, Revenue and Finance settings; self-service for employees and students.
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
import { financeNav } from './nav.js';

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
  ['/app-plan', appListView, staff],
  ['/app-plan/:id', appView, staff],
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

// The sidebar (./nav.js): "Your work" first for each office, the other groups folded below.
const nav = () => [...financeNav({ can, student: isStudent() }), ...(isStudent() ? [] : systemNav())];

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
    advances: async () => (can('finance.disburse') || can('finance.accounts') ? q('advancesOverdue') : 0), // as on the dashboard: the offices that settle them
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

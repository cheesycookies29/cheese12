// ATLAS Finance – document routing and attachments (FMIS PL-55, PL-117): what the server
// (server/finance-routing.js) and the screens (public/js/finance/views/routing.js) share.
//
// - The documents that move between offices, and carry files: PR, PO, IAR, ORS/BURS, DV, liquidation.
// - The routing offices: the offices a document passes through (Supply, BAC, Budget, Accounting,
//   Cashier, the head of agency). Each names the Finance permission its people have, so only that
//   office's people can say "Received" for it. The Control panel's responsibility centers (the
//   requesting offices) are routing offices too, open to anyone who can see the document.
// - The required attachments per transaction type, checked at Box C of the voucher. The built-in
//   lists are ATLAS's default, based on COA Circular 2012-001 (documentary requirements for common
//   government transactions) and shortened; they are not the circular itself. The Chief Accountant
//   confirms them against the circular and changes them.

export const DOC_KINDS = {
  pr: { label: 'Purchase request', short: 'PR' },
  po: { label: 'Purchase order', short: 'PO' },
  iar: { label: 'Inspection and Acceptance Report', short: 'IAR' },
  ors: { label: 'Obligation request (ORS/BURS)', short: 'ORS/BURS' },
  dv: { label: 'Disbursement voucher', short: 'DV' },
  liq: { label: 'Liquidation report', short: 'Liquidation' },
};
export const DOC_KIND_IDS = Object.keys(DOC_KINDS);

// Who may receive a document for a routing office: the people with this permission.
export const ROUTING_PERMISSIONS = [
  ['finance.procure', 'Procurement (supply office, BAC)'],
  ['finance.inventory', 'Inventory (supply office, inspection)'],
  ['finance.budget', 'Budget office'],
  ['finance.accounts', 'Accounting office'],
  ['finance.disburse', "Cashier's office (disbursing)"],
  ['finance.approve', 'Approving officer (head of agency)'],
  ['finance.property', 'Property'],
  ['finance.collect', 'Collecting'],
];

export const DEFAULT_ROUTING_OFFICES = [
  { code: 'SUPPLY', name: 'Supply and Property Office', permission: 'finance.procure' },
  { code: 'BAC', name: 'BAC Secretariat', permission: 'finance.procure' },
  { code: 'INSPECT', name: 'Inspection Committee', permission: 'finance.inventory' },
  { code: 'BUDGET', name: 'Budget Office', permission: 'finance.budget' },
  { code: 'ACCOUNTING', name: 'Accounting Office', permission: 'finance.accounts' },
  { code: 'CASHIER', name: "Cashier's Office", permission: 'finance.disburse' },
  { code: 'HEAD', name: 'Office of the Head of Agency', permission: 'finance.approve' },
];

// Transaction types of a voucher, for its list of required attachments.
export const TRANSACTION_TYPES = [
  ['goods', 'Purchase of goods'],
  ['services', 'General services (janitorial, security, utilities, repairs)'],
  ['contractor', 'Infrastructure and contractors'],
  ['rent', 'Rent and lease'],
  ['professional', 'Professional and consultancy services'],
  ['payroll', 'Payroll (from ATLAS People)'],
  ['other', 'Other payments (reimbursements, remittances, other agencies)'],
  ['ca-opex', 'Cash advance: operating expenses and activities'],
  ['ca-travel', 'Cash advance: local travel'],
  ['ca-foreign', 'Cash advance: foreign travel'],
  ['ca-payroll', 'Cash advance: payroll'],
  ['ca-sdo', 'Cash advance: special disbursing officer'],
];
export const TRANSACTION_TYPE_IDS = TRANSACTION_TYPES.map(([id]) => id);
export const typeLabel = (id) => TRANSACTION_TYPES.find(([k]) => k === id)?.[1] || id;

// Requirements met by a record in ATLAS rather than by a file: the voucher's own obligation, and
// the purchase request, request for quotation, abstract (with its approved award), purchase order
// and delivery (IAR) it pays, or the payroll it comes from.
export const RECORDS = {
  ors: 'The obligation request (ORS/BURS) in ATLAS',
  pr: 'The purchase request in ATLAS',
  rfq: 'The request for quotation in ATLAS, with its quotations',
  abstract: 'The abstract of quotations in ATLAS, with its approved award',
  po: 'The purchase order in ATLAS',
  iar: 'The Inspection and Acceptance Report in ATLAS',
  payroll: 'The payroll in ATLAS People',
};

const ORS = { id: 'ors', label: 'Obligation request (ORS/BURS), obligated', required: true, record: 'ors' };
// id: a short key, the same for the same document in every type (so one file meets it wherever it is asked).
export const DEFAULT_CHECKLISTS = {
  goods: [
    ORS,
    { id: 'pr', label: 'Approved purchase request', required: true, record: 'pr' },
    { id: 'rfq', label: 'Request for quotation and the quotations received (alternative modes)', required: false, record: 'rfq' },
    { id: 'abstract', label: 'Abstract of quotations or canvass (or the BAC resolution and notice of award)', required: true, record: 'abstract' },
    { id: 'po', label: 'Purchase order or contract, accepted by the supplier', required: true, record: 'po' },
    { id: 'invoice', label: 'Sales invoice or official receipt', required: true },
    { id: 'delivery', label: 'Delivery receipt', required: false },
    { id: 'iar', label: 'Inspection and Acceptance Report', required: true, record: 'iar' },
  ],
  services: [
    ORS,
    { id: 'contract', label: 'Contract or job order', required: true },
    { id: 'billing', label: 'Statement of account or billing', required: true },
    { id: 'accomplishment', label: 'Certificate of services rendered or accomplishment report', required: true },
  ],
  contractor: [
    ORS,
    { id: 'contract', label: 'Contract and notice to proceed', required: true },
    { id: 'pow', label: 'Approved program of work and detailed estimates', required: false },
    { id: 'swa', label: 'Statement of work accomplished', required: true },
    { id: 'inspection', label: "Inspection report by the agency's engineer", required: true },
    { id: 'billing', label: "Contractor's billing (request for payment)", required: true },
    { id: 'completion', label: 'Certificate of completion (final payment)', required: false },
  ],
  rent: [
    ORS,
    { id: 'lease', label: 'Lease contract', required: true },
    { id: 'billing', label: 'Statement of account or billing', required: true },
  ],
  professional: [
    ORS,
    { id: 'contract', label: 'Contract of service or engagement', required: true },
    { id: 'billing', label: 'Billing statement', required: true },
    { id: 'accomplishment', label: 'Accomplishment report or certificate of services rendered', required: true },
    { id: 'osg', label: 'OSG conformity and COA concurrence (legal services)', required: false },
  ],
  payroll: [
    ORS,
    { id: 'payroll', label: 'General payroll, approved', required: true, record: 'payroll' },
    { id: 'attendance', label: 'Approved daily time records or certificate of service', required: false },
  ],
  other: [
    { id: 'authority', label: 'Approved request or authority for the payment', required: true },
    { id: 'proof', label: 'Official receipts or other proof of the amount', required: false },
  ],
  'ca-opex': [
    ORS,
    { id: 'program', label: 'Approved program or activity design, with its budget', required: true },
    { id: 'designation', label: 'Office order designating the accountable officer', required: false },
  ],
  'ca-travel': [
    ORS,
    { id: 'travel-order', label: 'Approved office order or travel order', required: true },
    { id: 'itinerary', label: 'Approved itinerary of travel', required: true },
    { id: 'invitation', label: 'Invitation or notice of the meeting or training', required: false },
  ],
  'ca-foreign': [
    ORS,
    { id: 'travel-authority', label: 'Travel authority approved by the head of agency', required: true },
    { id: 'itinerary', label: 'Approved itinerary of travel', required: true },
    { id: 'invitation', label: 'Invitation or notice of the event', required: true },
    { id: 'flight', label: 'Flight itinerary or quotation', required: false },
  ],
  'ca-payroll': [
    ORS,
    { id: 'payroll', label: 'Approved payroll or list of payees', required: true },
    { id: 'designation', label: 'Office order designating the disbursing officer', required: true },
  ],
  'ca-sdo': [
    ORS,
    { id: 'designation', label: 'Office order designating the special disbursing officer', required: true },
    { id: 'program', label: 'Approved program or purpose, with its budget', required: true },
  ],
};

// File kinds accepted on Finance documents (server/dms/types.js families): PDFs, pictures and office documents.
export const ATTACH_FAMILIES = ['pdf', 'image', 'word', 'excel', 'powerpoint', 'legacy', 'opendocument', 'rtf', 'text'];
export const ATTACH_ACCEPT = '.pdf,.jpg,.jpeg,.png,.gif,.webp,.tif,.tiff,.bmp,.heic,.heif,.docx,.xlsx,.pptx,.doc,.xls,.ppt,.odt,.ods,.odp,.rtf,.txt,.csv';
export const MAX_ATTACH_MB = 15; // requests are limited to 20 MB, and files travel as base64

export const DEFAULT_ROUTING = {
  offices: DEFAULT_ROUTING_OFFICES,
  overdueDays: 3, // a document with one office longer than this is listed as waiting too long
  maxUploadMb: 10,
  // At Box C, a required attachment missing needs a reason from the accountant. On unless the Chief
  // Accountant turns it off; either way the voucher then prints the documents as lacking, never complete.
  checkAtBoxC: true,
  // Who says Received for a requesting office (a responsibility center): the people with this permission;
  // blank: the finance offices (anyone with Finance access), the safe default.
  requestingPermission: '',
  checklists: DEFAULT_CHECKLISTS,
  reviewed: null, // { at, by }: when the Chief Accountant last saved the lists
};

export function mergeRouting(s = {}) {
  const r = s && typeof s === 'object' ? s : {};
  const lists = r.checklists && typeof r.checklists === 'object' ? r.checklists : {};
  return {
    offices: Array.isArray(r.offices) && r.offices.length ? r.offices : DEFAULT_ROUTING_OFFICES,
    overdueDays: Number(r.overdueDays) > 0 ? Number(r.overdueDays) : DEFAULT_ROUTING.overdueDays,
    maxUploadMb: Math.min(MAX_ATTACH_MB, Number(r.maxUploadMb) > 0 ? Number(r.maxUploadMb) : DEFAULT_ROUTING.maxUploadMb),
    checkAtBoxC: r.checkAtBoxC === undefined ? DEFAULT_ROUTING.checkAtBoxC : Boolean(r.checkAtBoxC),
    requestingPermission: typeof r.requestingPermission === 'string' ? r.requestingPermission : DEFAULT_ROUTING.requestingPermission,
    checklists: Object.fromEntries(TRANSACTION_TYPE_IDS.map((t) => [t, Array.isArray(lists[t]) ? lists[t] : DEFAULT_CHECKLISTS[t]])),
    reviewed: r.reviewed || null,
  };
}

// "2 d 4 h", "5 h", "under an hour".
export function heldFor(hours) {
  const h = Math.max(0, Math.floor(Number(hours) || 0));
  if (h < 1) return 'under an hour';
  const d = Math.floor(h / 24);
  return d ? `${d} d${h % 24 ? ` ${h % 24} h` : ''}` : `${h} h`;
}

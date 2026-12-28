// Lines of business and the documents each application needs. Samples to confirm with the BPLO;
// an administrator can change the documents (Settings → Requirements).
export const LINES = [
  { code: 'sari', name: 'Sari-sari store', category: 'retailer', complexity: 'simple', tags: [] },
  { code: 'grocery', name: 'Grocery or general merchandise', category: 'retailer', complexity: 'simple', tags: [] },
  { code: 'rice', name: 'Rice and corn retailer', category: 'retailer', essential: true, complexity: 'simple', tags: [] },
  { code: 'pharmacy', name: 'Pharmacy', category: 'retailer', essential: true, complexity: 'complex', tags: ['health'] },
  { code: 'hardware', name: 'Hardware and construction supply', category: 'retailer', complexity: 'simple', tags: [] },
  { code: 'agri', name: 'Farm and fishing supply', category: 'retailer', essential: true, complexity: 'simple', tags: [] },
  { code: 'school', name: 'School and office supplies', category: 'retailer', essential: true, complexity: 'simple', tags: [] },
  { code: 'fuel', name: 'Fuel station', category: 'retailer', complexity: 'technical', tags: ['fuel', 'environment'] },
  { code: 'lpg', name: 'Cooking gas dealer', category: 'wholesaler', essential: true, complexity: 'complex', tags: ['fuel'] },
  { code: 'fish', name: 'Fish and seafood dealer', category: 'wholesaler', essential: true, complexity: 'simple', tags: ['food'] },
  { code: 'copra', name: 'Copra and farm produce trading', category: 'wholesaler', essential: true, complexity: 'simple', tags: [] },
  { code: 'ricemill', name: 'Rice or corn mill', category: 'manufacturer', essential: true, complexity: 'complex', tags: ['environment'] },
  { code: 'bakery', name: 'Bakery', category: 'manufacturer', essential: true, complexity: 'simple', tags: ['food'] },
  { code: 'water', name: 'Water refilling station', category: 'manufacturer', complexity: 'complex', tags: ['food', 'environment'] },
  { code: 'eatery', name: 'Eatery or restaurant', category: 'other', complexity: 'simple', tags: ['food'] },
  { code: 'salon', name: 'Barber shop or salon', category: 'contractor', complexity: 'simple', tags: ['health'] },
  { code: 'repair', name: 'Vehicle or motorcycle repair', category: 'contractor', complexity: 'simple', tags: ['environment'] },
  { code: 'internet', name: 'Internet or printing shop', category: 'contractor', complexity: 'simple', tags: [] },
  { code: 'construction', name: 'Construction contractor', category: 'contractor', complexity: 'complex', tags: [] },
  { code: 'lodging', name: 'Lodging or resort', category: 'contractor', complexity: 'complex', tags: ['food', 'environment'] },
  { code: 'lending', name: 'Lending or pawnshop', category: 'bank', complexity: 'complex', tags: [] },
];
export const lineOf = (code) => LINES.find((l) => l.code === code);

export const OWNERSHIP = {
  sole: { label: 'Sole proprietor', registration: 'DTI certificate' },
  partnership: { label: 'Partnership', registration: 'SEC certificate' },
  corporation: { label: 'Corporation', registration: 'SEC certificate' },
  cooperative: { label: 'Cooperative', registration: 'CDA certificate' },
};

// on: transactions; tag: only when a line of business has it; amend: only for that kind of change.
export const DEFAULT_REQUIREMENTS = [
  { id: 'registration', label: 'Business registration (DTI, SEC or CDA certificate)', on: ['new'], required: true },
  { id: 'location', label: 'Proof you may use the place (lease, title or consent of the owner)', on: ['new'], required: true },
  { id: 'sketch', label: 'Sketch or photo of the location', on: ['new'], required: true },
  { id: 'health', label: 'Health certificates of workers', on: ['new', 'renewal'], tag: 'food', required: true },
  { id: 'license', label: 'Licence for a health-related business', on: ['new', 'renewal'], tag: 'health', required: true },
  { id: 'fuel', label: 'Fuel or gas safety certificate', on: ['new', 'renewal'], tag: 'fuel', required: true },
  { id: 'environment', label: 'Environmental certificate, if one was issued', on: ['new'], tag: 'environment', required: false },
  { id: 'gross', label: 'Signed declaration of gross sales', on: ['renewal', 'retirement'], required: true },
  { id: 'support', label: 'Document that supports the change', on: ['amendment'], required: true },
];
export function requirementsFor({ type, lines = [] }, list = DEFAULT_REQUIREMENTS) {
  const tags = new Set(lines.flatMap((l) => lineOf(l.code)?.tags || []));
  return list.filter((r) => r.on.includes(type) && (!r.tag || tags.has(r.tag)));
}
const RANK = ['simple', 'complex', 'technical'];
export const complexityOf = (lines = []) => RANK[Math.max(0, ...lines.map((l) => RANK.indexOf(lineOf(l.code)?.complexity || 'simple')))];

export const CHECKLIST = ['Location matches the application', 'Exits are clear and marked', 'Fire extinguisher is present and charged', 'Premises are clean', 'Waste is separated and stored properly', 'Business name is displayed'];

// Fixed-date holidays. Eid'l Fitr, Eid'l Adha and other proclaimed days are added in Settings each year.
export const DEFAULT_HOLIDAYS = [2025, 2026, 2027].flatMap((y) => ['01-01', '01-21', '04-09', '05-01', '06-12', '08-21', '11-01', '11-30', '12-08', '12-25', '12-30', '12-31'].map((d) => `${y}-${d}`));

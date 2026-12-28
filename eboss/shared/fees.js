// Fees and taxes. The business tax schedules are the ceilings of the Bangsamoro Local Governance Code
// (Bangsamoro Autonomy Act No. 49, Sec. 167). The regulatory fees are SAMPLES until the municipality
// gives its Revenue Code; every figure is a setting with an effectivity date (Settings → Fees).
export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

// [gross sales below, tax for the year]; past the last row, `rate` of all gross sales.
const MANUFACTURERS = [[10000, 165], [15000, 220], [20000, 302], [30000, 440], [40000, 660], [50000, 825], [75000, 1320], [100000, 1650], [150000, 2200], [200000, 2750], [300000, 3850], [500000, 5500], [750000, 8000], [1000000, 10000], [2000000, 13750], [3000000, 16500], [4000000, 19800], [5000000, 23100], [6500000, 24375]];
const WHOLESALERS = [[1000, 18], [2000, 33], [3000, 50], [4000, 72], [5000, 100], [6000, 121], [7000, 143], [8000, 165], [10000, 187], [15000, 220], [20000, 275], [30000, 330], [40000, 440], [50000, 660], [75000, 990], [100000, 1320], [150000, 1870], [200000, 2420], [300000, 3300], [500000, 4400], [750000, 6600], [1000000, 8800], [2000000, 10000]];
const CONTRACTORS = [[5000, 27.5], [10000, 61.6], [15000, 104.5], [20000, 165], [30000, 275], [40000, 385], [50000, 550], [75000, 880], [100000, 1320], [150000, 1980], [200000, 2640], [250000, 3630], [300000, 4620], [400000, 6160], [500000, 8250], [750000, 9250], [1000000, 10250], [2000000, 11500]];

export const CATEGORIES = {
  manufacturer: { label: 'Manufacturer or processor', section: '167(a)', halves: true },
  wholesaler: { label: 'Wholesaler, distributor or dealer', section: '167(b)', halves: true },
  retailer: { label: 'Retailer', section: '167(d)', halves: true },
  contractor: { label: 'Contractor or service', section: '167(e)' },
  bank: { label: 'Bank or lending', section: '167(f)' },
  peddler: { label: 'Peddler', section: '167(g)' },
  other: { label: 'Other business', section: '167(h)' },
};

export const DEFAULT_FEES = {
  effectivity: '2026-01-01',
  tax: {
    manufacturer: { table: MANUFACTURERS, rate: 0.00375 },
    wholesaler: { table: WHOLESALERS, rate: 0.005 },
    contractor: { table: CONTRACTORS, rate: 0.005 },
    retailer: { first: 400000, rate: 0.02, excess: 0.01, barangayOnly: 50000 },
    bank: { rate: 0.005 },
    peddler: { flat: 50 },
    other: { rate: 0.02 },
    essentialShare: 0.5, // Sec. 167(c): at most half the regular rate
    newBusinessRate: 0.0005, // SAMPLE: first-year tax on capital
  },
  penalty: { dueMonthDay: '01-20', surcharge: 0.25, interest: 0.02, maxMonths: 36 }, // Secs. 190 and 191
  // on: the transactions a fee applies to. fund 'bfp' or 'barangay': collected for someone else.
  regulatory: [
    { id: 'mayor', label: "Mayor's permit fee", amount: 500, on: ['new', 'renewal'] },
    { id: 'zoning', label: 'Zoning clearance', amount: 300, on: ['new'], office: 'mpdo' },
    { id: 'sanitary', label: 'Sanitary inspection', amount: 200, on: ['new', 'renewal'], office: 'mho' },
    { id: 'building', label: 'Building inspection', amount: 250, on: ['new'], office: 'meo' },
    { id: 'environment', label: 'Garbage and environment fee', amount: 300, on: ['new', 'renewal'] },
    { id: 'plate', label: 'Business plate or sticker', amount: 150, on: ['new', 'renewal'] },
    { id: 'barangay', label: 'Barangay clearance', amount: 100, on: ['new', 'renewal'], fund: 'barangay' },
    { id: 'amend', label: 'Amendment fee', amount: 200, on: ['amendment'] },
    { id: 'closure', label: 'Certificate of closure', amount: 100, on: ['retirement'] },
  ],
  fire: { rate: 0.15, minimum: 500, on: ['new', 'renewal'] }, // SAMPLE, on the regulatory fees; for the BFP
};

function taxOf(category, gross, essential, tax) {
  const t = tax[category] || tax.other;
  let amount;
  if (category === 'peddler') amount = t.flat;
  else if (category === 'retailer') {
    if (gross <= t.barangayOnly) return { amount: 0, note: 'Taxed by the barangay only (Sec. 167)' };
    amount = Math.min(gross, t.first) * t.rate + Math.max(0, gross - t.first) * t.excess;
  } else if (t.table) amount = (t.table.find(([below]) => gross < below) || [0, gross * t.rate])[1];
  else amount = gross * t.rate;
  if (essential && CATEGORIES[category]?.halves) return { amount: round2(amount * tax.essentialShare), note: 'Essential goods: half rate (Sec. 167(c))' };
  return { amount: round2(amount), note: '' };
}

// Months late, a part of a month counting as one.
export function monthsLate(due, today) {
  if (today <= due) return 0;
  const [y1, m1, d1] = due.split('-').map(Number);
  const [y2, m2, d2] = today.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1) + (d2 > d1 ? 1 : 0);
}

// lines: [{ category, essential, gross, capital }]. Lines at the same rate are added up before the
// tax is worked out; lines at different rates are computed apart (Sec. 169).
export function assess({ type, lines = [], fees = DEFAULT_FEES, today, year, taxPaid = 0 }) {
  const items = [];
  if (type === 'new') {
    const capital = lines.reduce((s, l) => s + (Number(l.capital) || 0), 0);
    items.push({ id: 'tax-new', label: 'Business tax, first year', basis: `Capital ₱${capital.toLocaleString('en-PH')}`, amount: round2(capital * fees.tax.newBusinessRate), kind: 'tax' });
  } else if (type === 'renewal' || type === 'retirement') {
    const groups = new Map();
    for (const l of lines) {
      const key = `${l.category}|${l.essential ? 1 : 0}`;
      const g = groups.get(key) || { category: l.category, essential: Boolean(l.essential), gross: 0 };
      g.gross += Number(l.gross) || 0;
      groups.set(key, g);
    }
    for (const g of groups.values()) {
      const { amount, note } = taxOf(g.category, g.gross, g.essential, fees.tax);
      items.push({ id: `tax-${g.category}${g.essential ? '-e' : ''}`, label: `Business tax: ${CATEGORIES[g.category].label.toLowerCase()}`, basis: `Gross sales ₱${g.gross.toLocaleString('en-PH')}${note ? `. ${note}` : ''}`, amount, kind: 'tax' });
    }
    if (type === 'retirement' && taxPaid > 0) { // only the difference is due (Sec. 168)
      const due = items.reduce((s, i) => s + i.amount, 0);
      items.push({ id: 'tax-paid', label: 'Less: business tax already paid this year', basis: '', amount: -round2(Math.min(taxPaid, due)), kind: 'tax' });
    }
  }
  const regulatory = fees.regulatory.filter((f) => f.on.includes(type));
  for (const f of regulatory) items.push({ id: f.id, label: f.label, basis: 'Sample fee', amount: round2(f.amount), kind: 'fee', fund: f.fund || 'municipal' });
  if (fees.fire.on.includes(type)) {
    const base = regulatory.filter((f) => !f.fund).reduce((s, f) => s + f.amount, 0);
    items.push({ id: 'fire', label: 'Fire safety inspection fee', basis: 'Sample fee, collected for the BFP', amount: round2(Math.max(base * fees.fire.rate, fees.fire.minimum)), kind: 'fee', fund: 'bfp' });
  }
  if (type === 'renewal') {
    const months = Math.min(monthsLate(`${year}-${fees.penalty.dueMonthDay}`, today), fees.penalty.maxMonths);
    if (months > 0) {
      const base = items.filter((i) => (i.fund || 'municipal') === 'municipal').reduce((s, i) => s + i.amount, 0);
      const surcharge = round2(base * fees.penalty.surcharge);
      items.push({ id: 'surcharge', label: 'Surcharge for late renewal', basis: `${fees.penalty.surcharge * 100}% (Sec. 191)`, amount: surcharge, kind: 'penalty' });
      items.push({ id: 'interest', label: 'Interest', basis: `${fees.penalty.interest * 100}% a month for ${months} month${months > 1 ? 's' : ''} (Sec. 191)`, amount: round2((base + surcharge) * fees.penalty.interest * months), kind: 'penalty' });
    }
  }
  return { items, total: round2(items.reduce((s, i) => s + i.amount, 0)) };
}

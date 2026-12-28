// Fictional data. It is made by running the real steps through the API on a clock that starts a year
// ago, so every history, fee, receipt and audit entry is one the program really produced.
import { emptyData } from './db.js';
import { createApi } from './api.js';
import { hashPassword } from './auth.js';
import { newId } from './util.js';
import { ymd, isWorkingDay } from '../shared/workflow.js';
import { requirementsFor } from '../shared/catalog.js';

export const DEMO_PASSWORD = 'demo1234';
export const STAFF = [
  ['bplo', 'Rowan Abad', 'bplo'], ['zoning', 'Jessie Molina', 'reviewer', 'mpdo'], ['health', 'Alex Dimaporo', 'reviewer', 'mho'],
  ['engineering', 'Robin Castro', 'reviewer', 'meo'], ['environment', 'Dana Lucero', 'reviewer', 'menro'], ['fire', 'Chris Panganiban', 'reviewer', 'bfp'],
  ['inspector', 'Sam Villareal', 'inspector'], ['assessor', 'Pat Soriano', 'assessor'], ['cashier', 'Jamie Ocampo', 'treasury'],
  ['mayor', 'Demo Mayor', 'mayor'], ['admin', 'Demo Administrator', 'admin'],
];
const OWNERS = ['Nura Sample', 'Omar Sample', 'Lita Sample', 'Hassan Sample', 'Grace Sample', 'Yusuf Sample', 'Marites Sample', 'Amina Sample'];

// Businesses that existed before this system: [name, line, barangay, gross sales, owner]. Owner -1 is the demo account.
const EXISTING = [
  ['Baybay Sunrise Store', 'sari', 'Poblacion', 310000, -1], ['Lagoon View Eatery', 'eatery', 'Lorenzo', 640000, -1],
  ['Three Palms Copra Trading', 'copra', 'Narra', 2400000, 0], ['Blue Net Fish Dealer', 'fish', 'Calilangan', 1850000, 1], ['Harbor Road Hardware', 'hardware', 'Poblacion', 3200000, 2],
  ['Morning Star Bakery', 'bakery', 'Poblacion', 720000, 3], ['Seaside Pharmacy', 'pharmacy', 'Poblacion', 2100000, 4], ['Hilltop Rice Mill', 'ricemill', 'Batuan', 1400000, 5],
  ['Corner Clip Barber Shop', 'salon', 'Macao', 180000, 6], ['Green Field Farm Supply', 'agri', 'Matampay', 950000, 7], ['Crossroads Motor Repair', 'repair', 'Lumbac', 420000, 0],
  ['Clear Spring Water Station', 'water', 'Igabay', 560000, 1], ['Pearl Bay Lodge', 'lodging', 'Buisan', 1100000, 2], ['Kapit-Bahay Grocery', 'grocery', 'Ilian', 1500000, 3],
];
// New businesses over the year: [name, line, barangay, capital, owner, months ago].
const STARTED = [
  ['Little Reef Sari-Sari', 'sari', 'Budas', 35000, 4, 10], ['Quick Print Corner', 'internet', 'Poblacion', 180000, 5, 9], ['Golden Grain Rice Store', 'rice', 'Tataya', 220000, 6, 8],
  ['Coconut Grove Cafe', 'eatery', 'Lorenzo', 150000, 7, 6], ['Island Gas Depot', 'lpg', 'Lower Itil', 450000, 0, 5], ['Bright Pages School Supply', 'school', 'Poblacion', 120000, 1, 4],
  ['Solid Base Builders', 'construction', 'Upper Itil', 1200000, 2, 3], ['Tides Seafood Dealer', 'fish', 'Banago', 260000, 3, 2],
];

function samplePdf(label) {
  const content = `BT /F1 20 Tf 60 740 Td (SAMPLE - ${label.replace(/[()\\]/g, '')}) Tj 0 -30 Td /F1 12 Tf (Fictional document made for the eBOSS prototype.) Tj ET`;
  const parts = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>', `<</Length ${content.length}>>stream\n${content}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  let out = '%PDF-1.4\n';
  const at = parts.map((p, i) => { const o = out.length; out += `${i + 1} 0 obj${p}endobj\n`; return o; });
  const x = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`;
  return Buffer.from(out, 'latin1').toString('base64');
}

export async function seedDemo(db, realClock = () => new Date()) {
  for (const k of Object.keys(db.data)) delete db.data[k];
  Object.assign(db.data, emptyData());
  const holidays = db.data.settings.holidays;
  const today = realClock();
  let at = today;
  const api = createApi(db, { clock: () => at });
  const password = await hashPassword(DEMO_PASSWORD);
  const addUser = (username, name, role, office, n) => { const u = { id: newId(), username, name, email: `${username.replace(/@.*/, '')}@example.com`, mobile: `0917000${String(1000 + n)}`, role, office: office || '', password, active: true, createdAt: today.toISOString() }; db.data.users.push(u); return u; };
  STAFF.forEach(([username, name, role, office], i) => addUser(username, name, role, office, i));
  const demoOwner = addUser('owner', 'Demo Owner', 'applicant', '', 50);
  const owners = OWNERS.map((name, i) => addUser(`owner${i + 2}`, name, 'applicant', '', 60 + i));
  const ownerOf = (i) => (i < 0 ? demoOwner : owners[i]);
  const birthYear = today.getFullYear();
  const businesses = EXISTING.map(([name, line, barangay, , o], i) => {
    const owner = ownerOf(o);
    const b = { id: newId(), no: `BIN-${birthYear - 2 - (i % 3)}-${String(i + 1).padStart(5, '0')}`, ownerId: owner.id, status: 'active', since: `${birthYear - 2 - (i % 3)}-02-10`, name, tradeName: '', ownership: i % 5 === 2 ? 'corporation' : i % 7 === 5 ? 'cooperative' : 'sole', registrationNo: `SAMPLE-${1000 + i}`, ownerName: owner.name, barangay, address: `Purok ${1 + (i % 6)}`, area: 20 + i * 9, employees: 1 + (i % 9), lines: [{ code: line, capital: 0, gross: 0 }] };
    db.data.businesses.push(b);
    return b;
  });

  // ----- The steps, put on a calendar and then run in order -----
  const queue = [];
  let order = 0;
  const add = (date, fn) => { queue.push({ date, order: order += 1, fn }); };
  const plus = (date, n) => { const d = new Date(date); const step = n < 0 ? -1 : 1; let left = Math.abs(n); while (left > 0) { d.setDate(d.getDate() + step); if (isWorkingDay(ymd(d), holidays)) left -= 1; } return d; };
  const ago = (n) => (n === 0 ? new Date(today) : plus(today, -n));
  const act = (user, method, path, body) => api.as(user, method, path, body);

  // stop: the last step to run. days: working days between steps, [accept, review, assess, pay, approve].
  function plan({ user, type, form, business, date, stop = 'released', days = [0, 1, 0, 0, 0], late = {} }) {
    const ref = {};
    const lines = form.lines || business?.lines || [];
    let when = date;
    const then = (n, name, fn) => { when = plus(when, n); add(when, fn); return name === stop; };
    add(date, async () => {
      const a = await act(user, 'POST', '/api/my/applications', { type, businessId: business?.id, form });
      ref.id = a.id;
      for (const r of requirementsFor({ type, lines }).filter((x) => x.required)) await act(user, 'POST', `/api/my/applications/${a.id}/files`, { requirement: r.id, name: `${r.id}.pdf`, data: samplePdf(r.label) });
      if (stop !== 'draft') await act(user, 'POST', `/api/my/applications/${a.id}/submit`);
    });
    if (['draft', 'submitted'].includes(stop)) return;
    const staff = (who, step, body) => act(who, 'POST', `/api/staff/applications/${ref.id}/${step}`, body);
    if (then(days[0], 'accepted', () => staff('bplo', 'accept'))) return;
    const offices = { new: ['zoning', 'health', 'engineering', 'environment', 'fire'], renewal: ['health', 'fire'] }[type] || [];
    const hold = late.waiting || [];
    when = plus(when, days[1]);
    if (late.visit) add(when, () => act('fire', 'POST', '/api/staff/inspections', { applicationId: ref.id, inspectorId: db.data.users.find((u) => u.username === 'inspector').id, date: ymd(late.visit > at ? late.visit : at) }));
    for (const o of offices.filter((x) => !hold.includes(x))) add(when, () => staff(o, 'review', { decision: 'endorsed', remarks: '', certNo: `${o.slice(0, 3).toUpperCase()}-${1000 + order}` }));
    if (late.returned) add(when, () => staff(late.returned[0], 'review', { decision: 'returned', remarks: late.returned[1] }));
    if (late.disapproved) add(when, () => staff(late.disapproved[0], 'review', { decision: 'disapproved', remarks: late.disapproved[1] }));
    if (['review', 'assessment'].includes(stop)) return;
    if (then(days[2], 'payment', () => staff('assessor', 'issue'))) return;
    if (then(days[3], 'approval', () => {
      const app = db.data.applications.find((a) => a.id === ref.id);
      if (app.status !== 'payment') return null;
      return order % 3 ? act(user, 'POST', `/api/my/applications/${ref.id}/pay`, { channel: order % 2 ? 'wallet' : 'bank' }) : staff('cashier', 'collect', { receiptNo: `OR-${70000 + db.data.audit.length}`, amount: app.assessment.total });
    })) return;
    then(days[4], 'released', () => staff('mayor', 'approve', { decision: 'approve' }));
  }
  const formFor = (name, line, barangay, capital, owner, i) => ({ businessName: name, ownerName: owner.name, ownership: 'sole', registrationNo: `SAMPLE-${2000 + i}`, barangay, address: `Purok ${1 + (i % 6)}`, area: 18 + i * 7, employees: 1 + (i % 5), lines: [{ code: line, capital }], confirm: true });

  // January renewals; early in a year, last January's.
  const janYear = today.getMonth() >= 2 ? birthYear : birthYear - 1;
  EXISTING.forEach(([, line, , gross, o], i) => plan({ user: ownerOf(o).username, type: 'renewal', business: businesses[i], date: plus(new Date(janYear, 0, 4 + i, 9 + (i % 7), 10), i > 11 ? 14 : 0), form: { lines: [{ code: line, gross }], confirm: true }, days: [0, i % 3, i % 2, 1, i % 4 === 3 ? 4 : 1] }));
  STARTED.forEach(([name, line, barangay, capital, o, months], i) => plan({ user: ownerOf(o).username, type: 'new', date: plus(new Date(today.getFullYear(), today.getMonth() - months, 6 + i, 10, 20), 0), form: formFor(name, line, barangay, capital, ownerOf(o), i), days: [1, 1 + (i % 2), 0, 1, i === 4 ? 5 : 1] }));

  // What is on the desks today.
  const fresh = (user, name, line, barangay, capital, i, rest) => plan({ user: user < 0 ? 'owner' : owners[user].username, type: 'new', form: formFor(name, line, barangay, capital, ownerOf(user), 20 + i), ...rest });
  fresh(0, 'Sunset Grill House', 'eatery', 'Lorenzo', 280000, 0, { date: ago(0), stop: 'submitted' });
  fresh(1, 'Mountain Fresh Produce', 'copra', 'Matanog', 90000, 1, { date: ago(1), stop: 'submitted' });
  fresh(2, 'Coastal Fuel Stop', 'fuel', 'Magulalung Oriental', 4500000, 2, { date: ago(9), stop: 'review', late: { waiting: ['engineering', 'fire'], visit: ago(0) } });
  fresh(3, 'Rainbow Mini Mart', 'grocery', 'Purakan', 380000, 3, { date: ago(5), stop: 'review', days: [0, 1, 0, 0, 0], late: { waiting: ['environment'] } });
  fresh(4, 'Fisherfolk Ice and Gas', 'lpg', 'Bagoaingud', 520000, 4, { date: ago(6), stop: 'review', late: { waiting: ['health', 'fire'] } });
  fresh(5, 'Stitch and Style Salon', 'salon', 'Plasan', 75000, 5, { date: ago(2), stop: 'review', late: { waiting: ['zoning', 'health', 'engineering', 'environment', 'fire'] } });
  fresh(-1, 'Baywalk Water Refilling', 'water', 'Poblacion', 240000, 6, { date: ago(4), stop: 'review', late: { waiting: ['health', 'fire'], returned: ['health', 'Please upload clearer health certificates. The second page cannot be read.'] } });
  fresh(6, 'Riverbend Hardware', 'hardware', 'Lalabuan', 900000, 7, { date: ago(3), stop: 'assessment' });
  fresh(-1, 'Lagoon View Catering', 'eatery', 'Lorenzo', 160000, 8, { date: ago(3), stop: 'payment' });
  fresh(7, 'Pandan Bakery', 'bakery', 'Molimoc', 130000, 9, { date: ago(3), stop: 'approval', days: [0, 1, 0, 1, 0] });
  fresh(0, 'Kabayan Motor Parts', 'repair', 'Barorao', 210000, 10, { date: ago(2), stop: 'approval', days: [0, 1, 0, 0, 0] });
  fresh(1, 'Seawall Billiards', 'internet', 'Pindolonan', 60000, 11, { date: ago(30), stop: 'review', late: { waiting: ['zoning'], disapproved: ['zoning', 'The lot is in a protected shoreline zone. Another site may be proposed.'] } });
  add(ago(0), () => act('owner', 'POST', '/api/my/applications', { type: 'new', form: { businessName: 'Harborlight Souvenirs', ownerName: 'Demo Owner', barangay: 'Poblacion', lines: [{ code: 'grocery', capital: 50000 }] } }));

  const DAY = (d) => ymd(d);
  queue.sort((x, y) => (DAY(x.date) === DAY(y.date) ? x.order - y.order : x.date - y.date));
  const firstOf = {};
  for (const step of queue) {
    // Within a day the steps are minutes apart from 8:15, and none is in the future.
    const day = DAY(step.date);
    firstOf[day] = (firstOf[day] ?? -1) + 1;
    const t = new Date(step.date);
    t.setHours(8, 15 + firstOf[day] * 4, 0, 0);
    at = t > today ? new Date(today) : t;
    await step.fn();
  }
  for (const n of db.data.notices) if (n.at < ago(5).toISOString()) n.read = true;
  db.save();
}

// A Finance office for tests: the accounts (accountant, budget, cashier, supply, head), a year's budget and
// the steps of a purchase, on a clock the test moves (f.go).
import { setup } from './support.js';

const PW = 'password123';
const PAP = '310100100001000';
export async function financeOffice(at = '2026-08-10') {
  let today = at;
  const env = setup({ clock: () => new Date(`${today}T10:00:00`), options: { rateLimits: 'off' } });
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const people = [['accountant', 'acct', 'Alma Accountant'], ['budget', 'budget', 'Ben Budget'], ['cashier', 'cash', 'Cora Cashier'], ['supply', 'supply', 'Sam Supply'], ['approver', 'head', 'Hector Head']];
  const users = {};
  for (const [role, username, name] of people) users[username] = await admin.post('/api/finance/users', { role, username, name, password: PW, mustChangePassword: false });
  const f = { env, d: env.db.data, users };
  const signIn = async () => {
    await admin.post('/api/admin/auth/login', { username: 'admin', password: PW });
    for (const [, u] of people) await (f[u] ||= env.client()).post('/api/hub/login', { username: u, password: PW });
  };
  f.admin = admin;
  f.go = async (d) => {
    today = d;
    await signIn();
  };
  await signIn();
  await f.acct.put('/api/finance/settings', {
    fiscalYear: Number(at.slice(0, 4)), offices: [{ code: 'ADM', name: 'Administrative Services' }], paps: [{ code: PAP, name: 'Higher Education Program' }],
    bankAccounts: [{ name: 'DBP – MDS', number: 'MDS-1', fund: '01', code: '10104040', kind: 'mds' }, { name: 'Land Bank', number: '0000-1', fund: '05', code: '10102020' }],
    signatories: { cashier: { name: 'Cora Cashier', title: 'Cashier III' }, accountant: { name: 'Alma Accountant', title: 'Chief Accountant' }, head: { name: 'Hector Head', title: 'University President' } },
  });
  f.card = (b) => f.acct.post('/api/finance/cards', b);
  f.supplier = await f.card({ kind: 'supplier', name: 'Bicol Office Depot, Inc.', tin: '123-456-789-000', vat: 'exempt', taxType: 'corporation', nature: 'none', bankName: 'Land Bank', bankAccount: '1234567890' });
  f.janitor = await f.card({ kind: 'supplier', name: 'CleanPro Services', tin: '222-333-444-000', vat: 'exempt', taxType: 'individual', nature: 'none' });
  f.officer = await f.card({ kind: 'officer', name: 'Cora Cashier', userId: users.cash.id, bond: { amount: 100000, expires: '2028-12-31' } });
  const ap = await f.budget.post('/api/finance/appropriations', { fund: '01', pap: PAP, cls: 'MOOE', kind: 'GAA – New appropriations', ref: 'GAA', amount: 1000000 });
  f.al = await f.budget.post('/api/finance/allotments', { fund: '01', pap: PAP, cls: 'MOOE', ref: `GARO-${at.slice(0, 4)}-MOOE`, amount: 600000, appropriationId: ap.id, date: `${at.slice(0, 4)}-01-05` });
  f.nca = await f.budget.post('/api/finance/ncas', { no: 'NCA-1', date: `${at.slice(0, 7)}-01`, amount: 800000 });
  f.item = await f.supply.post('/api/finance/items', { stockNo: 'S1', description: 'Paper', unit: 'ream', code: '10404010', reorderPoint: 1 });

  f.obligate = async (amount, date, payee = f.janitor, code = '50212020') => {
    const o = await f.budget.post('/api/finance/obligations', { fund: '01', payeeId: payee.id, office: 'ADM', particulars: 'Services', lines: [{ allotmentId: f.al.id, code, amount }] });
    return f.budget.post(`/api/finance/obligations/${o.id}/obligate`, { date });
  };
  // A voucher as far as `to`: draft (submitted), certified, approved or paid (by check).
  let checkNo = 100;
  f.voucher = async (body, to = 'paid') => {
    const date = body.date || today;
    const dv = await f.cash.post('/api/finance/dvs', { fund: '01', nature: 'none', mode: 'check', office: 'ADM', particulars: 'Payment', submit: true, ...body, date });
    if (to === 'draft') return dv;
    await f.certify(dv, date);
    if (to === 'certified') return dv;
    await f.head.post(`/api/finance/dvs/${dv.id}/approve`, { date });
    if (to === 'paid') await f.pay(dv, date);
    return dv;
  };
  f.certify = (dv, date = today) => f.acct.post(`/api/finance/dvs/${dv.id}/certify`, { docsComplete: true, missingReason: 'With the paper voucher', date });
  f.pay = (dv, date = today) => f.cash.post(`/api/finance/dvs/${dv.id}/pay`, { checkNo: String((checkNo += 1)), date });
  // as: what the items are received as (supplies in stock unless given).
  // The office's approved plan, then a purchase order for `lines` ({ qty, unitCost }) obligated and (unless
  // to is 'draft' or 'obligated') approved.
  f.order = async (lines, { to = 'approved', by = f.supply, date = today, fund = '01', as = { category: 'supply', itemId: f.item.id, code: '10404010' } } = {}) => {
    const all = lines.map((l) => ({ description: 'Paper', unit: 'ream', qty: l.qty, unitCost: l.unitCost, mode: 'Small Value Procurement', quarter: 3, fund, code: '50203010' }));
    let plan = f.d.finPpmps?.find((p) => p.status === 'approved' && p.office === 'ADM');
    if (!plan) {
      const p = await f.supply.post('/api/finance/ppmps', { office: 'ADM', fy: Number(date.slice(0, 4)), type: 'final', items: [{ ...all[0], qty: 5000, unitCost: 100 }], submit: true });
      plan = await f.head.post(`/api/finance/ppmps/${p.id}/approve`);
      const app = await f.supply.post('/api/finance/apps', { fy: Number(date.slice(0, 4)), type: 'final', resolutionNo: 'BAC-1', reason: 'Start' });
      await f.head.post(`/api/finance/apps/${app.id}/approve`);
    }
    const items = all.map((l) => ({ ...l, ppmpKey: plan.items[0].key }));
    const pr = await f.supply.post('/api/finance/prs', { office: 'ADM', fund, date, purpose: 'Paper', submit: true, items });
    await f.head.post(`/api/finance/prs/${pr.id}/approve`);
    const po = await by.post('/api/finance/pos', { prId: pr.id, supplierId: f.supplier.id, date, deliveryDate: date, office: 'ADM', fund, mode: 'Small Value Procurement', place: 'Supply', quotes: [], items: pr.items.map((i, k) => ({ ...i, ...as, prLine: k })) });
    if (to === 'draft') return po;
    const { orsId } = await f.supply.post(`/api/finance/pos/${po.id}/ors`, { allotments: { MOOE: f.al.id } });
    await f.budget.post(`/api/finance/obligations/${orsId}/obligate`, { date });
    if (to === 'approved') await f.head.post(`/api/finance/pos/${po.id}/approve`);
    return { ...po, orsId };
  };
  let invoice = 0;
  f.deliver = (po, qty, date = today) => f.supply.post('/api/finance/iars', { poId: po.id, date, invoiceNo: `INV-${(invoice += 1)}`, inspectedBy: 'Ina Inspector', lines: [{ line: 0, qty }] });
  f.saaodb = (fy) => f.budget.get(`/api/finance/budget/saaodb?fund=01&fy=${fy}`);
  f.aging = async (asOf) => (await f.budget.get(`/api/finance/budget/aging?asOf=${asOf}&fund=01`)).total;
  f.raod = (fy) => f.budget.get(`/api/finance/budget/raod?fund=01&cls=MOOE&fy=${fy}`);
  // Balance of an account (debit less credit), of one card if given.
  f.balance = (code, cardId) => Math.round(f.d.finJournals.filter((j) => j.status === 'posted').flatMap((j) => j.lines).filter((l) => l.code === code && (!cardId || l.cardId === cardId)).reduce((s, l) => s + (l.debit - l.credit) * 100, 0)) / 100;
  return f;
}

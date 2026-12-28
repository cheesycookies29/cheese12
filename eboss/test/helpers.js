import { memoryDb } from '../server/db.js';
import { createApi } from '../server/api.js';
import { setPasswordCost } from '../server/auth.js';
import { STAFF } from '../server/demo.js';

setPasswordCost(1024);
process.env.TZ = 'Asia/Manila';
export const PDF = Buffer.from('%PDF-1.4 sample').toString('base64');
// An empty office with its staff and two owners, on a clock the test can move.
export function office(start = '2026-03-02T09:00:00+08:00') {
  const db = memoryDb();
  const time = { now: new Date(start) };
  const user = (id, role, off = '') => db.data.users.push({ id, username: id, name: `Test ${id}`, email: `${id}@example.com`, mobile: '09170000000', role, office: off, active: true, password: '' });
  for (const [id, , role, off] of STAFF) user(id, role, off);
  user('ana', 'applicant');
  user('ben', 'applicant');
  const api = createApi(db, { clock: () => time.now });
  const as = api.as;
  const day = (d) => { time.now = new Date(`${d}T09:00:00+08:00`); };
  const form = { businessName: 'Test Store', ownerName: 'Test Ana', barangay: 'Poblacion', address: 'Purok 1', lines: [{ code: 'sari', capital: 100000 }], confirm: true };
  async function send(who = 'ana', type = 'new', extra = {}, businessId) {
    const a = await as(who, 'POST', '/api/my/applications', { type, businessId, form: { ...form, ...extra } });
    for (const r of a.requirements.filter((x) => x.required)) await as(who, 'POST', `/api/my/applications/${a.id}/files`, { requirement: r.id, name: 'a.pdf', data: PDF });
    await as(who, 'POST', `/api/my/applications/${a.id}/submit`);
    return a.id;
  }
  const staff = (who, id, step, body = {}) => as(who, 'POST', `/api/staff/applications/${id}/${step}`, body);
  const endorse = async (id, offices = ['zoning', 'health', 'engineering', 'environment', 'fire']) => { for (const o of offices) await staff(o, id, 'review', { decision: 'endorsed' }); };
  async function release(id, offices) {
    await staff('bplo', id, 'accept');
    await endorse(id, offices);
    const { total } = (await staff('assessor', id, 'issue')).assessment;
    if (total) await as(db.data.applications.find((a) => a.id === id).ownerId, 'POST', `/api/my/applications/${id}/pay`, { channel: 'wallet' });
    return staff('mayor', id, 'approve', { decision: 'approve' });
  }
  return { db, api, as, day, send, staff, endorse, release, time };
}

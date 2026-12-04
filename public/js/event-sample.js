// The sample guest page (0.85), /event/sample: what a guest sees, for staff to try on Generate QR.
// The server adds this script before /js/event.js on that address only (never on a real event's
// page, so guests download nothing more). It answers the guest page's requests here in the browser
// with made-up names and a made-up table, so nothing is sent to CORE: nobody is checked in, no
// phone id is made, and no real name is shown. It runs before event.js, so it can start each load
// afresh (its own storage keys, ending in :sample) and choose the way guests check in:
//   /event/sample#sample=pick|name|mobile&n=<the event's name>&d=<YYYY-MM-DD>
const p = new URLSearchParams(location.hash.slice(1));
const mode = ['pick', 'name', 'mobile'].includes(p.get('sample')) ? p.get('sample') : 'pick';
const name = String(p.get('n') || 'Sample event').slice(0, 120);
const date = /^\d{4}-\d{2}-\d{2}$/.test(p.get('d') || '') ? p.get('d') : '';
history.replaceState(null, '', location.pathname);

// A fresh start every time: forget what an earlier try kept, then the reception QR's key and this
// phone's id, as a phone that scanned the reception QR has them.
const DEVICE = `${'S'.repeat(22)}.${'A'.repeat(22)}`;
for (const s of [localStorage, sessionStorage]) {
  try {
    for (const k of Object.keys(s)) if (/^ca-[a-z0-9]+:sample(:|$)/.test(k)) s.removeItem(k);
  } catch {}
}
try {
  sessionStorage.setItem('ca-k:sample', 'sample');
  localStorage.setItem('ca-d2:sample', DEVICE);
} catch {}

export const SAMPLE_NAMES = ['BAUTISTA, Paolo', 'DELA CRUZ, Juan', 'DELA CRUZ, Maria', 'GARCIA, Ana', 'LIM, Grace', 'NAVARRO, Carlo', 'OCAMPO, Bea', 'REYES, José', 'SANTOS, Maria (Acme Corp)', 'SANTOS, Maria (Harbor Life)', 'TAN, Kevin', 'VILLANUEVA, Liza'];
const firstOf = (label) => (String(label).split(', ')[1] || '').replace(/ \(.*\)$/, '');
let first = '';
let polls = 0;
const json = (data) => Promise.resolve(new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } }));
// Checked in: waiting for a table, then (two polls later, about 5 seconds) Table 5.
const checkedIn = (who) => {
  first = who;
  polls = 0;
  return json({ token: 'sample', state: 'pending', title: '', firstName: who, table: null, seat: null, seq: 1, pollMs: 2500 });
};
const real = window.fetch.bind(window);
window.fetch = (url, opts = {}) => {
  const u = new URL(String(url), location.origin);
  if (!u.pathname.startsWith('/api/public/event/sample')) return real(url, opts);
  const path = u.pathname.slice('/api/public/event/sample'.length);
  let body = {};
  try {
    body = opts.body ? JSON.parse(opts.body) : {};
  } catch {}
  if (path === '' || path === '/') return json({ name, date, state: 'open', opensAt: null, checkIn: mode });
  if (path === '/device') return json({ state: 'device', device: DEVICE });
  if (path === '/names') return json({ state: 'names', names: SAMPLE_NAMES.map((label, i) => ({ pick: `s${i}`, label })), more: false, all: true });
  if (path === '/pick') return checkedIn(firstOf(SAMPLE_NAMES[Number(String(body.pick).slice(1))] || ''));
  if (path === '/walkin' || path === '/verify') return checkedIn(String(body.first || '').trim().slice(0, 40));
  if (path === '/status') {
    polls += 1;
    if (polls < 2) return json({ seq: 1, pollMs: 2500, unchanged: true });
    return json({ seq: 2, pollMs: 10000, state: 'seated', title: '', firstName: first, table: 5, seat: null, checkedInAt: null, emailed: false });
  }
  return json({ state: 'referred', referral: 'R-0000' });
};

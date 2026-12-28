// The staff workspace: each account sees the pages and the actions its role allows.
import { html, raw, mount, get, post, put, $, money, short, date, stamp, localDate, toast, ask, values, readFile, toggleDisplay, badge, clockText, feeTable, select, guard, timeline } from './ui.js';
import { permitPaper } from './permit.js';
import { TYPES, STATUSES, OPEN, OFFICES, REVIEWERS, COMPLEXITY, AMENDMENTS } from '/shared/workflow.js';
import { CHECKLIST } from '/shared/catalog.js';
import { ROLES } from '/shared/roles.js';

const app = $('#app');
let cfg; let user;
const may = (p) => user.permissions.includes(p);
const NAV = [['desk', 'Applications', 'apps.view'], ['inspections', 'Inspections', 'inspections.view'], ['permits', 'Permits', 'permits.view'], ['collections', 'Collections', 'collections'], ['dashboard', 'Dashboard', 'dashboard'], ['reports', 'Reports', 'reports'], ['settings', 'Settings', 'settings'], ['users', 'Accounts', 'users'], ['audit', 'Audit trail', 'audit'], ['outbox', 'Messages', 'audit']];
const go = (h) => { if (location.hash === h) show(); else location.hash = h; };
const refresh = () => show();
const nameOf = (code) => cfg.lines.find((l) => l.code === code)?.name || code;
const officeLabel = () => (user.office ? OFFICES[user.office].short : '');

function shell(title, content, active, actions = '') {
  document.title = `${title}, eBOSS staff`;
  mount(app, html`<a class="skip" href="#main">Skip to the page</a><header class="bar"><a class="brand" href="#/"><img src="/img/mark.svg" alt="" width="34" height="34"><span><b>eBOSS</b><small>${cfg.lgu.name}</small></span></a><span class="proto-tag">Prototype, fictional data</span><div class="who"><span><b>${user.name}</b><small>${user.roleLabel}${officeLabel() && user.role === 'reviewer' ? `, ${officeLabel()}` : ''}</small></span><button class="btn ghost small" data-act="theme">Dark</button><button class="btn ghost small" data-act="logout">Sign out</button></div></header>
  <nav class="side" aria-label="Main">${NAV.filter(([, , p]) => may(p)).map(([k, l]) => html`<a href="#/${k}" ${k === active ? raw('aria-current="page"') : ''}>${l}</a>`)}</nav>
  <main id="main" tabindex="-1"><div class="head"><h1>${title}</h1><div class="actions">${actions}</div></div>${content}</main>`);
}
function signin() {
  mount(app, html`<div class="proto">Prototype with fictional data. Not an official government site.</div><main class="narrow"><img src="/img/mark.svg" alt="" width="48" height="48"><h1>Staff workspace</h1><p class="muted">${cfg.lgu.name}</p><form class="stack" data-form="signin"><label>Username<input name="username" autocomplete="username" required></label><label>Password<input name="password" type="password" autocomplete="current-password" required></label><p class="form-error" role="alert" hidden></p><button class="btn">Sign in</button></form>
  <div class="note"><b>Demo accounts</b><p>All use the password <code>demo1234</code>. Choose one to fill in the username.</p><div class="chips">${['bplo', 'zoning', 'health', 'engineering', 'environment', 'fire', 'inspector', 'assessor', 'cashier', 'mayor', 'admin'].map((u) => html`<button class="chip" data-fill="${u}">${u}</button>`)}</div></div><p><a href="/">Public portal</a></p></main>`);
}

// ----- Applications -----
let view = 'mine'; let q = '';
async function desk() {
  const r = await get(`/api/staff/applications?view=${view}&q=${encodeURIComponent(q)}`);
  const tabs = [['mine', 'For my action'], ['open', 'In progress'], ['late', 'Due or late'], ['all', 'All']].filter(([k]) => k !== 'mine' || user.role !== 'admin');
  shell('Applications', html`<div class="tools"><div class="tabs" role="group" aria-label="Show">${tabs.map(([k, l]) => html`<button data-view="${k}" aria-pressed="${String(view === k)}">${l} <span>${r.counts[k]}</span></button>`)}</div><form data-form="search" class="inline-form"><input name="q" value="${q}" type="search" aria-label="Search by business, owner, barangay or reference" placeholder="Business, owner or reference"><button class="btn ghost">Search</button></form></div>
  ${r.items.length ? html`<table class="table"><thead><tr><th>Business</th><th>Reference</th><th>Type</th><th>Status</th><th>Waiting on</th><th>Time left</th></tr></thead><tbody>${r.items.map((a) => html`<tr><td><a href="#/app/${a.id}"><b>${a.name}</b></a><small>${a.lines}, ${a.barangay}</small></td><td>${a.ref}</td><td>${TYPES[a.type].short}</td><td>${badge('', STATUSES[a.status].tone, STATUSES[a.status].label)}</td><td>${waitingOn(a)}</td><td>${OPEN.includes(a.status) ? clockText(a.clock) : html`<span class="muted">Closed</span>`}</td></tr>`)}</tbody></table>` : html`<p class="empty">${view === 'mine' ? 'Nothing is waiting for you.' : 'No application matches.'}</p>`}`, 'desk');
}
const waitingOn = (a) => ({ submitted: 'BPLO', review: a.waiting.map((o) => OFFICES[o].short).join(', '), returned: 'Applicant', assessment: 'Assessor', payment: 'Applicant', approval: 'Mayor' }[a.status] || '');

async function application(id) {
  const a = await get(`/api/staff/applications/${id}`);
  const f = a.form;
  const mineReview = user.role === 'reviewer' && a.reviews.find((r) => r.office === user.office && r.status === 'pending') && ['review', 'returned'].includes(a.status);
  const act = [];
  const b = (k, label, cls = '') => act.push(html`<button class="btn ${cls}" data-do="${k}" data-id="${a.id}">${label}</button>`);
  if (a.status === 'submitted' && may('apps.accept')) { b('accept', 'Accept as complete'); b('return', 'Return to applicant', 'ghost'); }
  if (mineReview) { b('endorse', `Endorse for ${OFFICES[user.office].short}`); b('ask', 'Ask for a correction', 'ghost'); b('disapprove', 'Disapprove', 'ghost'); }
  if (a.status === 'review' && may('inspections.assign') && (user.role !== 'reviewer' || mineReview)) b('visit', 'Schedule an inspection', 'ghost');
  if (a.status === 'assessment' && may('apps.assess')) { b('issue', 'Issue order of payment'); b('adjust', 'Adjust', 'ghost'); }
  if (a.status === 'payment' && may('apps.collect')) b('collect', 'Record counter payment');
  if (a.status === 'approval' && may('apps.approve')) { b('approve', 'Approve and sign'); b('refuse', 'Disapprove', 'ghost'); }
  if (may('apps.extend') && a.clock?.running && a.clock.level !== 'late' && a.clock.limit <= COMPLEXITY[a.complexity].days) b('extend', 'Extend the time', 'ghost');
  current = a;
  shell(a.name, html`<p class="muted">${a.ref}, ${TYPES[a.type].label.toLowerCase()} for ${a.year}. ${badge('', STATUSES[a.status].tone, STATUSES[a.status].label)}</p>
  ${a.clock?.level === 'late' && a.clock.running ? html`<div class="note bad"><b>The time limit has passed</b><p>A complete and fully paid application not acted on in time is deemed approved (Republic Act No. 11032, Section 10). Act on it today and record the reason for the delay.</p></div>` : ''}
  ${a.returnNotes.map((n) => html`<div class="note warn"><b>Waiting for the applicant</b><p>${n.by}: ${n.remarks}</p></div>`)}
  <div class="actions bar-actions">${act.length ? act : html`<span class="muted">Nothing for your account to do here${OPEN.includes(a.status) ? ` now. Waiting on: ${waitingOn(a)}` : ''}.</span>`}</div>
  <div class="two"><div>
    <section class="card"><h2>Processing time</h2><p>${clockText(a.clock, !OPEN.includes(a.status))}</p>${a.clock ? html`<p class="muted">${COMPLEXITY[a.complexity].label}, ${a.clock.limit} working days${a.clock.due ? `. Due ${date(a.clock.due)}` : ''}</p>` : ''}</section>
    ${a.reviews.length ? html`<section class="card"><h2>Office reviews</h2><ul class="offices">${a.reviews.map((r) => html`<li class="${r.status}"><b>${OFFICES[r.office].review}</b><span>${r.by || OFFICES[r.office].name}${r.certNo ? `, certificate ${r.certNo}` : ''}${r.remarks ? html`<br>${r.remarks}` : ''}</span><em>${{ pending: 'Pending', endorsed: 'Endorsed', returned: 'Asked for a correction', disapproved: 'Disapproved' }[r.status]}</em></li>`)}</ul></section>` : ''}
    ${a.inspections.length ? html`<section class="card"><h2>Inspections</h2>${a.inspections.map((i) => html`<p><b>${date(i.date)}, ${OFFICES[i.office].short}</b><br>${i.result ? html`${resultText(i.result)}${i.result.findings ? html`<br>${i.result.findings}` : ''}${i.result.photo ? html`<br><a href="/api/files/${i.result.photo}" target="_blank" rel="noopener">See photo</a>` : ''}${i.result.lat != null ? html`<br><span class="muted">Location ${i.result.lat}, ${i.result.lng}</span>` : ''}` : 'Scheduled'}</p>`)}</section>` : ''}
    <section class="card"><h2>Business</h2><dl class="facts"><div><dt>Owner</dt><dd>${f.ownerName}</dd></div><div><dt>Ownership</dt><dd>${cfg.ownership[f.ownership]?.label}, ${f.registrationNo || 'no number given'}</dd></div><div><dt>Address</dt><dd>${f.address}, Barangay ${f.barangay}</dd></div><div><dt>Lines of business</dt><dd>${f.lines.map((l) => html`${nameOf(l.code)}${l.gross ? `, gross ${money(l.gross)}` : l.capital ? `, capital ${money(l.capital)}` : ''}<br>`)}</dd></div>${f.amend && html`<div><dt>Change</dt><dd>${AMENDMENTS[f.amend.kind]}: ${f.amend.kind === 'line' ? nameOf(f.amend.line) : f.amend.to}</dd></div>`}${f.lastDay && html`<div><dt>Last day</dt><dd>${date(f.lastDay)}</dd></div>`}<div><dt>Floor area, workers</dt><dd>${f.area} sq m, ${f.employees}</dd></div><div><dt>Contact</dt><dd>${a.owner.email}<br>${a.owner.mobile}</dd></div></dl></section>
  </div><div>
    <section class="card"><h2>Documents</h2><ul class="files">${a.requirements.map((r) => html`<li><span>${r.label}</span>${a.docs[r.id] ? html`<a href="/api/files/${a.docs[r.id].id}" target="_blank" rel="noopener">Open</a>` : html`<span class="muted">${r.required ? 'Missing' : 'None'}</span>`}</li>`)}</ul></section>
    ${a.assessment ? html`<section class="card"><h2>Fees</h2>${feeTable(a.assessment)}${a.payment ? html`<p>${badge('', 'ok', 'Paid')} ${a.payment.channel}, receipt ${a.payment.receiptNo}, ${stamp(a.payment.at)}</p>` : ''}</section>` : ''}
    ${a.permit ? html`<section class="card"><h2>${a.permit.kind === 'closure' ? 'Certificate' : 'Permit'}</h2><p><a href="#/permit/${a.permit.id}">${a.permit.no}</a></p></section>` : ''}
    <section class="card"><h2>History</h2>${timeline(a.history)}</section></div></div>`, 'desk', html`<a class="btn ghost" href="#/desk">Back to the list</a>`);
}
const resultText = (r) => ({ pass: 'Passed', reinspect: `Correct by ${date(r.deadline)}`, fail: 'Failed' }[r.recommendation]);
let current;
const reason = (label = 'Reason') => html`<label>${label}<textarea name="remarks" rows="3" required maxlength="500"></textarea></label>`;
const DO = {
  accept: (a, url) => ask({ title: 'Accept as complete', button: 'Accept', body: html`<p>The processing time starts today.</p><label>Class of transaction${select('complexity', Object.entries(COMPLEXITY).map(([k, c]) => [k, `${c.label}: ${c.days} working days`]), a.complexity)}</label>`, save: (v) => run(`${url}/accept`, v, 'Accepted') }),
  return: (a, url) => ask({ title: 'Return to the applicant', button: 'Return', body: reason('What must be corrected'), save: (v) => run(`${url}/return`, v, 'Returned') }),
  endorse: (a, url) => ask({ title: 'Endorse this application', button: 'Endorse', body: html`<label>Certificate or clearance number<input name="certNo" maxlength="40"></label><label>Remarks<textarea name="remarks" rows="2"></textarea></label>`, save: (v) => run(`${url}/review`, { ...v, decision: 'endorsed' }, 'Endorsed') }),
  ask: (a, url) => ask({ title: 'Ask for a correction', button: 'Send to the applicant', body: html`<p>The processing time stops until the applicant sends it again. Other offices can keep reviewing.</p>${reason('What must be corrected')}`, save: (v) => run(`${url}/review`, { ...v, decision: 'returned' }, 'Sent to the applicant') }),
  disapprove: (a, url) => ask({ title: 'Disapprove this application', button: 'Disapprove', danger: true, body: html`<p>This ends the application. The applicant will read your reason.</p>${reason()}`, save: (v) => run(`${url}/review`, { ...v, decision: 'disapproved' }, 'Disapproved') }),
  visit: async (a) => { const people = await get('/api/staff/inspectors'); ask({ title: 'Schedule an inspection', button: 'Schedule', body: html`<label>Inspector${select('inspectorId', people.map((p) => [p.id, p.name]))}</label>${user.role === 'reviewer' ? '' : html`<label>For${select('office', a.reviews.filter((r) => r.status === 'pending').map((r) => [r.office, OFFICES[r.office].name]))}</label>`}<label>Date<input type="date" name="date" min="${localDate()}" value="${localDate()}" required></label>`, save: (v) => run('/api/staff/inspections', { ...v, applicationId: a.id }, 'Scheduled') }); },
  issue: (a, url) => ask({ title: 'Issue the order of payment', button: `Issue for ${money(a.assessment.total)}`, body: feeTable(a.assessment), save: () => run(`${url}/issue`, {}, 'Order of payment issued') }),
  adjust: (a, url) => ask({ title: 'Adjust the assessment', button: 'Add adjustment', body: html`<label>Amount<input name="amount" type="number" step="0.01" required><small>Use a minus sign to take off</small></label><label>Reason and legal basis<textarea name="reason" rows="2" required></textarea></label>`, save: (v) => run(`${url}/adjust`, v, 'Adjusted') }),
  collect: (a, url) => ask({ title: 'Record a counter payment', button: 'Record payment', body: html`<p>${a.assessment.orderNo}: <b>${money(a.assessment.total)}</b></p><label>Amount received<input name="amount" type="number" step="0.01" min="0" required></label><label>Official receipt number<input name="receiptNo" required maxlength="30"></label>`, save: (v) => run(`${url}/collect`, v, 'Payment recorded') }),
  approve: (a, url) => ask({ title: `Approve ${a.name}`, button: 'Approve and sign', body: html`<p>Your name, the date and a signature code go on the ${a.type === 'retirement' ? 'certificate' : 'permit'}, and it is released to the applicant.</p>`, save: () => run(`${url}/approve`, { decision: 'approve' }, 'Signed and released') }),
  refuse: (a, url) => ask({ title: 'Disapprove this application', button: 'Disapprove', danger: true, body: reason(), save: (v) => run(`${url}/approve`, { ...v, decision: 'refuse' }, 'Disapproved') }),
  extend: (a, url) => ask({ title: 'Extend the processing time', button: 'Extend once', body: html`<p>The law allows one extension of the same length. The applicant is told the reason.</p><label>Reason<textarea name="reason" rows="3" required></textarea></label>`, save: (v) => run(`${url}/extend`, v, 'Extended') }),
};
const run = async (url, body, done) => { await post(url, body); toast(done); refresh(); };

// ----- Inspections -----
async function inspections() {
  const list = await get('/api/staff/inspections');
  shell('Inspections', list.length ? html`<div class="visits">${list.map((i) => html`<article class="card"><div class="head"><h2>${i.name}</h2>${i.status === 'scheduled' ? badge('', i.date < localDate() ? 'warn' : 'info', i.date === localDate() ? 'Today' : date(i.date)) : badge('', { pass: 'ok', reinspect: 'warn', fail: 'bad' }[i.result?.recommendation] || 'muted', i.status === 'superseded' ? 'Visited again' : resultText(i.result))}</div><p>${i.address}, Barangay ${i.barangay}<br><span class="muted">${i.lines}. For ${OFFICES[i.office].name}. ${i.inspector}</span></p>${i.result?.findings ? html`<p>${i.result.findings}</p>` : ''}${i.status === 'scheduled' && may('inspections.record') ? html`<a class="btn" href="#/visit/${i.id}">Record the visit</a>` : ''}</article>`)}</div>` : html`<p class="empty">No inspections${user.role === 'inspector' ? ' are assigned to you' : ' yet'}.</p>`, 'inspections');
}
async function visit(id) {
  const i = (await get('/api/staff/inspections')).find((x) => x.id === id);
  if (!i) return go('#/inspections');
  shell(i.name, html`<div class="narrow left"><p>${i.address}, Barangay ${i.barangay}</p><form class="stack" data-form="visit" data-id="${i.id}"><fieldset class="stack"><legend>Tick what you saw</legend>${CHECKLIST.map((c, n) => html`<label class="tick big"><input type="checkbox" name="c${n}" value="1"> ${c}</label>`)}</fieldset><label>Findings<textarea name="findings" rows="3"></textarea></label><label>Photo<input type="file" name="photo" accept="image/jpeg,image/png" capture="environment"></label><div><button type="button" class="btn ghost" data-act="locate">Add my location</button> <span id="loc" class="muted">Not added</span><input type="hidden" name="lat"><input type="hidden" name="lng"></div><label>Recommendation${select('recommendation', [['pass', 'Passed'], ['reinspect', 'Correct and inspect again'], ['fail', 'Failed']], 'pass', 'data-rec')}</label><label data-deadline hidden>Correct by<input type="date" name="deadline" min="${localDate()}"></label><p class="form-error" role="alert" hidden></p><button class="btn">Save the inspection</button></form></div>`, 'inspections', html`<a class="btn ghost" href="#/inspections">Back</a>`);
  return undefined;
}

// ----- Permits, collections, dashboard, reports -----
const PTONE = { active: 'ok', closed: 'muted', retired: 'muted', replaced: 'muted', expired: 'warn', suspended: 'bad', revoked: 'bad' };
async function permits() {
  const list = await get(`/api/staff/permits?q=${encodeURIComponent(q)}`);
  shell('Permits', html`<form data-form="search" class="inline-form tools"><input name="q" value="${q}" type="search" aria-label="Search permits" placeholder="Number, business or barangay"><button class="btn ghost">Search</button></form>
  ${list.length ? html`<table class="table"><thead><tr><th>Number</th><th>Business</th><th>Barangay</th><th>Issued</th><th>Valid until</th><th>Status</th>${may('permits.status') && html`<th>Change</th>`}</tr></thead><tbody>${list.map((p) => html`<tr><td><a href="#/permit/${p.id}">${p.no}</a></td><td>${p.name}</td><td>${p.barangay}</td><td>${date(p.issuedAt)}</td><td>${date(p.validUntil)}</td><td>${badge('', PTONE[p.status], p.status)}</td>${may('permits.status') && html`<td>${['active', 'suspended'].includes(p.status) ? html`<button class="btn ghost small" data-permit="${p.id}" data-status="${p.status}" data-no="${p.no}">Change</button>` : ''}</td>`}</tr>`)}</tbody></table>` : html`<p class="empty">No permit matches.</p>`}`, 'permits');
}
async function permit(id) { const p = await get(`/api/permits/${id}`); shell(p.no, html`<div class="paper-page">${permitPaper(p, cfg.lgu)}</div>`, 'permits', html`<button class="btn" data-act="print">Print</button>`); }
let day = localDate();
async function collections() {
  const c = await get(`/api/staff/collections?day=${day}`);
  shell('Collections', html`<div class="tools"><label>Day<input type="date" value="${day}" data-day max="${localDate()}"></label></div><section class="card"><h2>${money(c.total)} on ${date(c.day)}</h2>${c.items.length ? html`<table class="table"><thead><tr><th>Channel</th><th>Payments</th><th>Total</th></tr></thead><tbody>${Object.entries(c.channels).map(([k, v]) => html`<tr><td>${k}</td><td>${v.count}</td><td>${money(v.total)}</td></tr>`)}</tbody></table><h2>Payments</h2><table class="table"><thead><tr><th>Reference</th><th>Business</th><th>Receipt</th><th>Channel</th><th>Amount</th></tr></thead><tbody>${c.items.map((i) => html`<tr><td><a href="#/app/${i.id}">${i.ref}</a></td><td>${i.name}</td><td>${i.receiptNo}</td><td>${i.channel}</td><td>${money(i.amount)}</td></tr>`)}</tbody></table>` : html`<p class="empty">No payment on this day.</p>`}</section>`, 'collections');
}
const monthName = (m, long) => date(`${m}-01`, long ? { month: 'long', year: 'numeric' } : { month: 'short' });
// One series a chart, so one colour and no legend. The same numbers are in a table under each.
function columns(title, rows, key, fmt) {
  const max = Math.max(1, ...rows.map((r) => r[key]));
  const top = rows.findIndex((r) => r[key] === Math.max(...rows.map((x) => x[key])));
  return html`<section class="card"><h2>${title}</h2><div class="columns" role="img" aria-label="${title}. The numbers are in the table below.">${rows.map((r, i) => html`<div class="col" data-tip="${monthName(r.month, true)}: ${fmt(r[key])}"><b>${i === top || i === rows.length - 1 ? fmt(r[key]) : ''}</b><i style="height:${(r[key] / max) * 100}%"></i><span>${monthName(r.month)}</span></div>`)}</div><details><summary>Show as a table</summary><table class="table"><thead><tr><th>Month</th><th>${title}</th></tr></thead><tbody>${rows.map((r) => html`<tr><td>${monthName(r.month, true)}</td><td>${fmt(r[key])}</td></tr>`)}</tbody></table></details></section>`;
}
const bars = (title, rows) => { const max = Math.max(1, ...rows.map((r) => r[1])); return html`<section class="card"><h2>${title}</h2><table class="bars"><tbody>${rows.map(([k, v]) => html`<tr><th scope="row">${k}</th><td><span style="width:${(v / max) * 100}%"></span></td><td>${v}</td></tr>`)}</tbody></table></section>`; };
async function dashboard() {
  const d = await get('/api/staff/dashboard');
  const tile = (l, v, note, tone = '') => html`<div class="tile ${tone}"><dt>${l}</dt><dd>${v}</dd><small>${note}</small></div>`;
  shell('Dashboard', html`<dl class="tiles">${tile('In progress', d.open, `${d.due} due within a day or so`)}${tile('Over the time limit', d.late, d.late ? 'Open the late list and act today' : 'None', d.late ? 'bad' : '')}${tile('Decided on time', d.onTime == null ? 'None yet' : `${d.onTime}%`, `Of ${d.decided} decided, ${d.averageDays ?? 0} working days on average`)}${tile(`Collected in ${d.year}`, short(d.revenue), 'Including amounts for the BFP and barangays')}${tile('Active businesses', d.businesses, 'In the register')}</dl>
  <div class="grid2">${columns('Applications received', d.months, 'received', (n) => String(n))}${columns('Collections', d.months, 'revenue', short)}${bars('Waiting at each office', d.offices.map((o) => [OFFICES[o.office].short, o.waiting]))}${bars('Businesses by barangay, top 8', d.barangays)}</div>`, 'dashboard', html`<button class="btn ghost" data-act="late">See late list</button>`);
}
function reports() {
  const R = [['businesses', 'Business register', 'Every registered business, its lines, place and status'], ['collections', 'Collections', 'Each payment, split between the municipality, the barangay and the BFP'], ['processing', 'Processing time', 'Working days used against the limit, for the ease-of-doing-business report'], ['permits', 'Permits', 'Every permit and certificate issued']];
  shell('Reports', html`<div class="visits">${R.map(([k, n, d]) => html`<article class="card"><h2>${n}</h2><p>${d}</p><a class="btn ghost" href="/api/staff/reports/${k}" download>Download CSV</a></article>`)}</div>`, 'reports');
}

// ----- Administration -----
async function settings() {
  const s = await get('/api/staff/settings');
  const fees = s.nextFees || s.fees;
  const routes = { new: 'New permit', renewal: 'Renewal', 'amendment:name': 'Change of name', 'amendment:address': 'Change of address', 'amendment:line': 'Change of line', 'amendment:ownership': 'Change of owner', retirement: 'Retirement' };
  shell('Settings', html`<section class="card"><h2>Fees</h2><p class="muted">Sample amounts until the municipality gives its Revenue Code. They apply to assessments made from the date below.</p>${s.nextFees ? html`<p class="warnline">These new fees start on ${date(s.nextFees.effectivity)}. Until then the present ones apply.</p>` : ''}<form data-form="fees"><div class="fee-grid">${fees.regulatory.map((f) => html`<label>${f.label}<input name="${f.id}" type="number" min="0" step="0.01" value="${f.amount}"></label>`)}<label>Late surcharge (%)<input name="_surcharge" type="number" min="0" max="25" step="0.1" value="${fees.penalty.surcharge * 100}"></label><label>Interest a month (%)<input name="_interest" type="number" min="0" max="2" step="0.1" value="${fees.penalty.interest * 100}"></label><label>In effect from<input name="_effectivity" type="date" value="${fees.effectivity}"></label></div><p class="form-error" role="alert" hidden></p><button class="btn">Save fees</button></form></section>
  <section class="card"><h2>Offices that review each application</h2><table class="table"><thead><tr><th>Transaction</th>${REVIEWERS.map((o) => html`<th>${OFFICES[o].short}</th>`)}</tr></thead><tbody>${Object.entries(routes).map(([k, l]) => html`<tr data-route="${k}"><td>${l}</td>${REVIEWERS.map((o) => html`<td><input type="checkbox" value="${o}" aria-label="${l}, ${OFFICES[o].short}" ${s.routing[k].includes(o) ? raw('checked') : ''}></td>`)}</tr>`)}</tbody></table></section>
  <section class="card"><h2>Documents asked for</h2><table class="table"><thead><tr><th>Document</th><th>For</th><th>Needed</th><th></th></tr></thead><tbody>${s.requirements.map((r) => html`<tr><td>${r.label}</td><td>${r.on.map((x) => TYPES[x].short).join(', ')}</td><td>${r.required ? 'Yes' : 'If there is one'}</td><td><button class="btn ghost small" data-req="${r.id}" data-label="${r.label}" data-required="${r.required ? 1 : ''}">Edit</button></td></tr>`)}</tbody></table></section>
  <section class="card"><h2>Demo data</h2><p>Puts back the fictional data as it was. Everything entered since is removed and everyone is signed out.</p><button class="btn danger" data-act="reset">Reset demo data</button></section>`, 'settings');
}
async function users() {
  const list = await get('/api/staff/users');
  shell('Accounts', html`<table class="table"><thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Status</th><th></th></tr></thead><tbody>${list.map((u) => html`<tr><td>${u.name}</td><td>${u.username}</td><td>${u.roleLabel}${u.role === 'reviewer' ? `, ${OFFICES[u.office].short}` : ''}</td><td>${badge('', u.active ? 'ok' : 'muted', u.active ? 'On' : 'Off')}</td><td>${u.id === user.id ? '' : html`<button class="btn ghost small" data-user="${u.id}" data-on="${u.active ? '' : 1}">Turn ${u.active ? 'off' : 'on'}</button>`}</td></tr>`)}</tbody></table>`, 'users');
}
async function audit() {
  const r = await get(`/api/staff/audit?q=${encodeURIComponent(q)}`);
  shell('Audit trail', html`<div class="note ${r.chain.ok ? 'ok' : 'bad'}"><b>${r.chain.ok ? `All ${r.chain.count} entries are intact` : `Entry ${r.chain.brokenAt} was changed`}</b><p>Each entry is sealed to the one before it, so a change shows here.</p></div><form data-form="search" class="inline-form tools"><input name="q" value="${q}" type="search" aria-label="Search the audit trail" placeholder="Person, action or reference"><button class="btn ghost">Search</button></form><table class="table"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Record</th><th>Detail</th></tr></thead><tbody>${r.items.map((e) => html`<tr><td>${stamp(e.at)}</td><td>${e.actor}${e.role && html`<small>${ROLES[e.role].label}</small>`}</td><td>${e.action}</td><td>${e.record}</td><td>${e.detail}</td></tr>`)}</tbody></table>`, 'audit', html`<a class="btn ghost" href="/api/staff/audit.csv" download>Download CSV</a>`);
}
async function outbox() {
  const list = await get('/api/staff/outbox');
  shell('Messages', html`<div class="note"><b>These were not sent</b><p>The prototype has no e-mail or SMS service. This page shows what applicants would receive.</p></div><table class="table"><thead><tr><th>When</th><th>By</th><th>To</th><th>Message</th></tr></thead><tbody>${list.map((m) => html`<tr><td>${stamp(m.at)}</td><td>${m.channel}</td><td>${m.to}</td><td><b>${m.title}</b><small>${m.body}</small></td></tr>`)}</tbody></table>`, 'outbox');
}

// ----- Events -----
const FORMS = {
  async signin(v) { const r = await post('/api/auth/login', v); if (r.user.role === 'applicant') { await post('/api/auth/logout'); throw new Error('This account belongs to a business owner. Sign in on the public portal.'); } user = r.user; view = user.role === 'admin' ? 'open' : 'mine'; q = ''; if (location.hash && location.hash !== '#/') location.hash = '#/'; else show(); },
  async search(v) { q = v.q; if (q && view === 'mine') view = 'all'; show(); },
  async visit(v, form) { const file = form.photo.files[0]; await post(`/api/staff/inspections/${form.dataset.id}/result`, { ...v, checklist: CHECKLIST.map((_, n) => Boolean(v[`c${n}`])), photo: file ? await readFile(file) : null }); toast('Inspection saved'); go('#/inspections'); },
  async fees(v) { const { _surcharge, _interest, _effectivity, ...regulatory } = v; await put('/api/staff/settings/fees', { regulatory, surcharge: Number((_surcharge / 100).toFixed(4)), interest: Number((_interest / 100).toFixed(4)), effectivity: _effectivity }); toast('Fees saved'); refresh(); },
};
const ACTS = {
  async logout() { await post('/api/auth/logout'); user = null; go('#/'); },
  theme() { toggleDisplay('theme'); },
  print() { window.print(); },
  late() { view = 'late'; q = ''; if (!may('apps.view')) return; go('#/desk'); },
  locate() { if (!navigator.geolocation) { toast('This browser cannot give a location.', true); return; } $('#loc').textContent = 'Finding your location…'; navigator.geolocation.getCurrentPosition((p) => { $('[name=lat]').value = p.coords.latitude; $('[name=lng]').value = p.coords.longitude; $('#loc').textContent = `Added, within ${Math.round(p.coords.accuracy)} m`; }, () => { $('#loc').textContent = 'Not added: allow location for this site and try again'; }, { enableHighAccuracy: true, timeout: 15000 }); },
  reset() { ask({ title: 'Reset the demo data?', button: 'Reset', danger: true, body: html`<label>Type RESET to confirm<input name="confirm" required autocomplete="off"></label>`, save: async (v) => { await post('/api/staff/demo/reset', v); user = null; toast('The demo data is back as it was'); go('#/'); } }); },
};
app.addEventListener('submit', async (e) => { const f = e.target.closest('[data-form]'); if (!f) return; e.preventDefault(); const b = $('button.btn:not([type=button])', f); b.disabled = true; try { await FORMS[f.dataset.form](values(f), f); } catch (err) { const p = $('.form-error', f); if (p) { p.hidden = false; p.textContent = err.message; } else toast(err.message, true); } finally { b.disabled = false; } });
app.addEventListener('click', guard(async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.act) await ACTS[d.act](b);
  else if (d.fill) { $('[name=username]').value = d.fill; $('[name=password]').value = 'demo1234'; } else if (d.view) { view = d.view; q = ''; show(); } else if (d.do) await DO[d.do](current, `/api/staff/applications/${d.id}`);
  else if (d.permit) ask({ title: `Change ${d.no}`, body: html`<label>Status${select('status', d.status === 'active' ? [['suspended', 'Suspend'], ['revoked', 'Revoke']] : [['active', 'Put back in force'], ['revoked', 'Revoke']])}</label><label>Reason<textarea name="reason" rows="2" required></textarea></label>`, save: (v) => run(`/api/staff/permits/${d.permit}/status`, v, 'Permit changed') });
  else if (d.req) ask({ title: 'Edit a document', body: html`<label>Name<input name="label" value="${d.label}" required></label><label class="tick"><input type="checkbox" name="required" value="1" ${d.required ? raw('checked') : ''}> Needed to submit</label>`, save: async (v) => { await put('/api/staff/settings/requirements', { id: d.req, label: v.label, required: Boolean(v.required) }); toast('Saved'); refresh(); } });
  else if (d.user) { await put(`/api/staff/users/${d.user}`, { active: Boolean(d.on) }); refresh(); }
}));
app.addEventListener('change', guard(async (e) => {
  if (e.target.matches('[data-day]')) { day = e.target.value || localDate(); show(); }
  if (e.target.matches('[data-rec]')) $('[data-deadline]').hidden = e.target.value !== 'reinspect';
  const row = e.target.closest('[data-route]');
  if (row) { await put('/api/staff/settings/routing', { key: row.dataset.route, offices: [...row.querySelectorAll(':checked')].map((c) => c.value) }); toast('Saved'); }
}));
// The value under the pointer on a chart.
const tip = document.createElement('div');
tip.className = 'tip';
document.body.append(tip);
app.addEventListener('pointermove', (e) => { const c = e.target.closest?.('[data-tip]'); tip.hidden = !c; if (c) { tip.textContent = c.dataset.tip; tip.style.left = `${Math.min(e.clientX + 12, innerWidth - tip.offsetWidth - 8)}px`; tip.style.top = `${e.clientY - 36}px`; } });
tip.hidden = true;

const PAGES = { desk, app: application, inspections, visit, permits, permit, collections, dashboard, reports, settings, users, audit, outbox };
let last = '';
const show = guard(async () => {
  tip.hidden = true;
  if (!user) return signin();
  const [, name, id] = location.hash.split('/');
  if (name !== last && !['app', 'visit', 'permit'].includes(name) && last !== 'app' && last) q = '';
  last = name;
  const home = user.role === 'inspector' ? inspections : desk;
  try { await (PAGES[name] || home)(id); } catch (err) {
    if (err.status === 401) { user = null; signin(); toast('Please sign in again.'); } else shell('This page could not be opened', html`<p>${err.message}</p>`);
  }
  return undefined;
});
window.addEventListener('hashchange', () => { if (location.hash === '#main') return; show(); window.scrollTo(0, 0); });
guard(async () => { [cfg, { user }] = await Promise.all([get('/api/public/config'), get('/api/auth/me')]); if (user?.role === 'applicant') user = null; if (user?.role === 'admin') view = 'open'; await show(); })();

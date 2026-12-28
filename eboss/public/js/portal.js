// The public portal: information, estimates, accounts, applications, payment and the permit.
import { html, raw, mount, get, post, put, api, $, money, date, stamp, localDate, toast, ask, values, readFile, store, toggleDisplay, badge, clockText, feeTable, select, guard, timeline } from './ui.js';
import { permitPaper } from './permit.js';
import { translate } from '/shared/i18n.js';
import { TYPES, STATUSES, OPEN, OFFICES, AMENDMENTS, COMPLEXITY } from '/shared/workflow.js';
import { requirementsFor } from '/shared/catalog.js';

const app = $('#app');
let cfg; let user; let my;
let lang = store.get('eboss.lang') || 'en';
let t = translate(lang);
const go = (h) => { if (location.hash === h) show(); else location.hash = h; };

function page(content, active = '') {
  document.documentElement.lang = lang;
  const link = (h, label) => html`<a href="${h}" ${active === h ? raw('aria-current="page"') : ''}>${t(label)}</a>`;
  mount(app, html`<a class="skip" href="#main">Skip to the page</a>
  <div class="proto">Prototype with fictional data. Not an official government site: do not enter real personal information.</div>
  <header class="top"><div class="wrap"><a class="brand" href="#/"><img src="/img/mark.svg" alt="" width="40" height="40"><span><b>${cfg.lgu.name}</b><small>eBOSS business permits</small></span></a>
    <nav aria-label="Main">${link('#/guide', 'Requirements and fees')}${user && link('#/my', 'My permits')}<a href="/verify">${t('Check a permit')}</a>${user ? html`<button class="linkish" data-act="logout">${t('Sign out')}</button>` : html`<a class="btn small" href="#/signin">${t('Sign in')}</a>`}</nav></div></header>
  <div class="weave" aria-hidden="true"></div>
  <main id="main" tabindex="-1">${content}</main>
  <footer class="foot"><div class="wrap"><div><b>Business Permits and Licensing Office</b><p>${cfg.lgu.hall}<br>Hours, hotline and e-mail: to be given by the municipality</p></div>
    <div><b>Display</b><p class="actions"><button class="btn ghost small" data-act="lang">${lang === 'fil' ? 'English' : 'Filipino'}</button><button class="btn ghost small" data-display="text">${t('Larger text')}</button><button class="btn ghost small" data-display="contrast">${t('High contrast')}</button><button class="btn ghost small" data-display="theme">${t('Dark')}</button></p></div>
    <div><b>Your information</b><p>The final privacy notice comes from the municipality's data protection officer.</p><p><a href="/staff/">Staff workspace</a></p></div></div></footer>`);
}

// ----- Home and guide -----
const DO = [['new', 'Open a new business', 'For a business that has no permit here yet.'], ['renewal', 'Renew a permit', 'Due by 20 January each year.'], ['amendment', 'Change permit details', 'New name, address, owner or line of business.'], ['retirement', 'Close a business', 'Settle what is due and get a certificate of closure.']];
const lineOptions = () => cfg.lines.map((l) => [l.code, l.name]).sort((a, b) => a[1].localeCompare(b[1]));
const estimator = () => html`<form class="estimate" data-form="estimate"><fieldset class="switch"><legend class="sr">Type</legend><label><input type="radio" name="type" value="new" checked><span>${t('New business')}</span></label><label><input type="radio" name="type" value="renewal"><span>${t('Renewal')}</span></label></fieldset>
  <label>${t('Line of business')}${select('line', lineOptions(), 'eatery')}</label><label><span id="est-label">${t('Capital')}</span><input name="value" type="number" min="0" step="0.01" inputmode="decimal" value="150000" required></label><button class="btn">${t('Show estimate')}</button></form><div id="estimate" aria-live="polite"></div>`;
function home() {
  page(html`<section class="hero"><div class="wrap"><div><h1>${t('Get your business permit without going from office to office.')}</h1><p class="lead">${t('Send one application. The offices review it at the same time, you pay, and you print the signed permit yourself.')}</p>
      <form class="inline-form" data-form="track"><label>${t('Permit number')}<input name="no" placeholder="BP-2026-00001" required></label><button class="btn accent">${t('Check')}</button></form></div>
      <div class="mini-paper" aria-hidden="true"><div class="weave"></div><p>${cfg.lgu.name}</p><b>Business Permit</b><strong>Morning Star Bakery</strong><span>Barangay Poblacion</span><i></i><em>Sample only</em></div></div></section>
    <section class="wrap block"><h2>${t('What do you need to do?')}</h2><div class="choices">${DO.map(([k, a, b]) => html`<button data-start="${k}"><b>${t(a)}</b><span>${t(b)}</span></button>`)}</div></section>
    <section class="tint"><div class="wrap block two"><div><h2>${t('How it works')}</h2><ol class="steps"><li><b>Apply online.</b> Fill in one form and attach clear photos or PDFs. You can stop and finish later.</li><li><b>The offices review it together.</b> Zoning, health, engineering, environment and fire safety each clear your application. An inspector may visit.</li><li><b>Pay online or at the Treasurer's Office.</b> Fees are itemised before you pay.</li><li><b>Print your permit.</b> Anyone can scan its code to see that it is real.</li></ol></div>
      <div><h2>${t('How long it takes')}</h2><p>The law gives the offices a fixed time, counted from the day your papers are complete.</p><dl class="limits">${Object.values(COMPLEXITY).map((c) => html`<div><dt>${c.label}</dt><dd>${c.days} <span>working days</span></dd></div>`)}</dl><p class="muted">Republic Act No. 11032, Section 9. The count stops while an application is back with you.</p></div></div></section>
    <section class="wrap block" id="cost"><h2>${t('What to prepare and what it may cost')}</h2>${estimator()}</section>`);
}
function guide() {
  const list = (type, lines) => html`<ul class="ticks">${requirementsFor({ type, lines }, cfg.requirements).map((r) => html`<li>${r.label}${r.required ? '' : ' (if you have one)'}</li>`)}</ul>`;
  page(html`<div class="wrap block"><h1>${t('Requirements and fees')}</h1><p class="lead">Choose your line of business to see your own list and an estimate. The documents and regulatory fees here are samples until the municipality confirms its list and Revenue Code.</p>${estimator()}
    <h2>Documents for every application of this type</h2><div class="cols">${Object.entries(TYPES).map(([k, v]) => html`<div><h3>${v.label}</h3>${list(k, [])}</div>`)}</div>
    <p>You do not need a separate barangay clearance: it is handled together with the permit.</p></div>`, '#/guide');
}

// ----- Accounts -----
const signin = () => page(html`<div class="narrow"><h1>${t('Sign in')}</h1><form class="stack" data-form="signin"><label>E-mail or username<input name="username" autocomplete="username" required></label><label>Password<input name="password" type="password" autocomplete="current-password" required></label><p class="form-error" role="alert" hidden></p><button class="btn">${t('Sign in')}</button></form>
  <p>No account yet? <a href="#/register">${t('Create an account')}</a></p><div class="note"><b>Demo account</b><p>Username <code>owner</code>, password <code>demo1234</code>. It has two businesses and applications at different steps.</p></div></div>`);
const register = () => page(html`<div class="narrow"><h1>${t('Create an account')}</h1><p class="warnline">This is a prototype. Use made-up details.</p><form class="stack" data-form="register"><label>Full name<input name="name" autocomplete="name" required></label><label>E-mail<input name="email" type="email" autocomplete="email" required></label><label>Mobile number<input name="mobile" type="tel" placeholder="0917 123 4567" autocomplete="tel" required></label><label>Password<input name="password" type="password" minlength="8" autocomplete="new-password" required><small>At least 8 characters</small></label><p class="form-error" role="alert" hidden></p><button class="btn">${t('Create an account')}</button></form></div>`);

// ----- My permits -----
async function mine() {
  my = await get('/api/my');
  const unread = my.notices.filter((n) => !n.read);
  page(html`<div class="wrap block"><div class="head"><h1>${t('My permits')}</h1><button class="btn" data-start="new">${t('Open a new business')}</button></div>
    ${my.applications.filter((a) => ['returned', 'payment', 'draft'].includes(a.status)).map((a) => html`<a class="todo ${a.status}" href="#/${a.status === 'payment' ? 'app' : 'apply'}/${a.id}"><b>${a.name}</b><span>${{ returned: 'An office asked for a correction', payment: `${money(a.total)} is due`, draft: 'Not sent yet' }[a.status]}</span><em>${{ returned: 'Correct it', payment: 'Pay', draft: 'Finish it' }[a.status]}</em></a>`)}
    <h2>${t('My businesses')}</h2>${my.businesses.length ? html`<div class="biz">${my.businesses.map((b) => html`<article><h3>${b.name}</h3><p class="muted">${b.lineNames}, Barangay ${b.barangay}</p>
      <p>${b.status === 'retired' ? badge('', 'muted', 'Closed') : b.permit ? html`${badge('', b.permit.status === 'active' ? 'ok' : 'bad', b.permit.status === 'active' ? 'Valid' : b.permit.status)} until ${date(b.permit.validUntil)}` : badge('', 'warn', 'No valid permit')}</p>
      ${b.renewSoon && !b.open ? html`<p class="warnline">${b.daysLeft == null || b.daysLeft < 0 ? 'Renew now' : `${b.daysLeft} days left. Renew by 20 January to avoid a surcharge`}.</p>` : ''}
      <div class="actions">${b.permit && html`<a class="btn ghost small" href="#/permit/${b.permit.id}">See permit</a>`}${b.status === 'active' && !b.open ? html`${b.renewSoon && html`<button class="btn small" data-start="renewal" data-biz="${b.id}">Renew</button>`}${b.canChange && html`<button class="btn ghost small" data-start="amendment" data-biz="${b.id}">Change</button>`}<button class="btn ghost small" data-start="retirement" data-biz="${b.id}">Close</button>` : b.open ? html`<a href="#/app/${b.open}">Application in progress</a>` : ''}</div></article>`)}</div>` : html`<p class="empty">No business yet. Open a new business to apply for its first permit.</p>`}
    <h2>${t('My applications')}</h2>${my.applications.length ? html`<table class="table"><thead><tr><th>Application</th><th>Business</th><th>Type</th><th>Status</th><th>Time</th></tr></thead><tbody>${my.applications.map((a) => html`<tr><td><a href="#/${a.status === 'draft' ? 'apply' : 'app'}/${a.id}">${a.ref || 'Draft'}</a></td><td>${a.name}</td><td>${TYPES[a.type].short}</td><td>${badge('', STATUSES[a.status].tone, t(STATUSES[a.status].label))}</td><td>${a.status === 'draft' ? '' : clockText(a.clock, !OPEN.includes(a.status))}</td></tr>`)}</tbody></table>` : html`<p class="empty">Nothing sent yet.</p>`}
    <h2>${t('Messages')} ${unread.length ? html`<span class="count">${unread.length}</span>` : ''}</h2>${my.notices.length ? html`<ul class="notices">${my.notices.slice(0, 8).map((n) => html`<li class="${n.read ? '' : 'new'}"><a href="#/app/${n.appId}"><b>${n.title}</b></a><span class="muted">${stamp(n.at)}</span><p>${n.body}</p></li>`)}</ul>` : html`<p class="empty">Messages about your applications appear here.</p>`}</div>`, '#/my');
  if (unread.length) post('/api/my/notices/read').catch(() => {});
}
const start = guard(async (type, businessId) => {
  if (!user) { store.set('eboss.next', type); toast('Sign in or create an account first.'); return go('#/signin'); }
  if (type !== 'new' && !businessId) { toast('Choose the business below.'); return go('#/my'); }
  const a = await post('/api/my/applications', { type, businessId });
  return go(`#/apply/${a.id}`);
});

// ----- The application form, one short step at a time; every step is saved -----
let draft; let step = 0;
const field = (label, name, value = '', extra = '', hint = '') => html`<label>${label}<input name="${name}" value="${value}" ${raw(extra)}>${hint && html`<small>${hint}</small>`}</label>`;
const lineRow = (l = {}) => html`<div class="line-row"><label>Line of business${select('line', [['', 'Choose'], ...lineOptions()], l.code)}</label><label>Capital in pesos<input name="capital" type="number" min="0" step="0.01" inputmode="decimal" value="${l.capital || ''}"></label><button type="button" class="btn ghost small" data-act="drop-line">Remove</button></div>`;
const nameOf = (code) => cfg.lines.find((l) => l.code === code)?.name;
const STEPS = {
  business: ['Your business', (f) => html`${field('Business name', 'businessName', f.businessName, 'required maxlength="120"', 'As written on your DTI, SEC or CDA certificate')}${field('Trade name, if different', 'tradeName', f.tradeName)}<label>Kind of ownership${select('ownership', Object.entries(cfg.ownership).map(([k, v]) => [k, v.label]), f.ownership)}</label>${field('Registration number', 'registrationNo', f.registrationNo)}${field("Owner's name", 'ownerName', f.ownerName || user.name, 'required')}
    <label>Barangay${select('barangay', [['', 'Choose'], ...cfg.lgu.barangays.map((b) => [b, b])], f.barangay, 'required')}</label>${field('Street, purok or landmark', 'address', f.address, 'required')}<div class="pair">${field('Floor area (sq m)', 'area', f.area || '', 'type="number" min="0" step="0.1" inputmode="decimal"')}${field('Number of workers', 'employees', f.employees || '', 'type="number" min="0" inputmode="numeric"')}</div>`],
  lines: ['What you sell or do', (f) => html`<p>Add each line of business and the capital you are putting into it.</p><div id="lines">${(f.lines.length ? f.lines : [{}]).map(lineRow)}</div><button type="button" class="btn ghost small" data-act="add-line">Add another line</button>`],
  gross: ['Gross sales', (f) => html`<p>Enter the total sales of the past calendar year. The business tax is worked out from this.</p>${f.lines.map((l) => html`<label>${nameOf(l.code)}<input name="gross:${l.code}" type="number" min="0" step="0.01" inputmode="decimal" value="${l.gross || ''}" required></label>`)}${field('Number of workers now', 'employees', f.employees || '', 'type="number" min="0"')}`],
  change: ['What changes', (f) => html`<label>What do you want to change?${select('kind', Object.entries(AMENDMENTS), f.amend?.kind, 'data-kind')}</label><div data-for="name ownership address">${field('New details', 'to', f.amend?.to)}</div><div data-for="address"><label>New barangay${select('newBarangay', [['', 'Choose'], ...cfg.lgu.barangays.map((b) => [b, b])], f.amend?.barangay)}</label></div><div data-for="line"><label>Line to add${select('newLine', [['', 'Choose'], ...lineOptions()], f.amend?.line)}</label></div>`],
  closing: ['Closing details', (f) => html`${field('Last day of business', 'lastDay', f.lastDay, `type="date" max="${localDate()}" required`)}<p>Sales from 1 January up to that day. Tax already paid this year is taken off.</p>${f.lines.map((l) => html`<label>${nameOf(l.code)}<input name="gross:${l.code}" type="number" min="0" step="0.01" value="${l.gross || ''}" required></label>`)}`],
  documents: ['Documents', () => html`<p>PDF, JPG or PNG, up to 5 MB each. A clear phone photo is fine.</p><p class="warnline">Prototype: attach a sample file, never a real document.</p>${draft.requirements.map((r) => html`<div class="doc ${draft.docs[r.id] ? 'has' : ''}"><div><b>${r.label}</b><span>${draft.docs[r.id] ? draft.docs[r.id].name : r.required ? 'Needed' : 'Only if you have one'}</span></div><label class="btn ghost small">${draft.docs[r.id] ? 'Replace' : 'Attach'}<input type="file" class="sr" data-doc="${r.id}" accept=".pdf,.jpg,.jpeg,.png"></label></div>`)}`],
  check: ['Check and send', (f) => html`${summary(draft)}<fieldset class="stack"><legend>How will you get the permit?</legend><label class="tick"><input type="radio" name="delivery" value="pickup" ${f.delivery !== 'courier' ? raw('checked') : ''}> Print it myself or pick it up</label><label class="tick"><input type="radio" name="delivery" value="courier" ${f.delivery === 'courier' ? raw('checked') : ''}> Courier, at my cost</label></fieldset><label class="tick"><input type="checkbox" name="confirm" value="1" ${f.confirm ? raw('checked') : ''}> The details and documents are true and correct.</label>`],
};
const FLOW = { new: ['business', 'lines', 'documents', 'check'], renewal: ['gross', 'documents', 'check'], amendment: ['change', 'documents', 'check'], retirement: ['closing', 'documents', 'check'] };
const summary = (a) => { const f = a.form; return html`<dl class="facts"><div><dt>Business</dt><dd>${f.businessName}</dd></div><div><dt>Owner</dt><dd>${f.ownerName}</dd></div><div><dt>Address</dt><dd>${f.address}, Barangay ${f.barangay}</dd></div><div><dt>Lines</dt><dd>${f.lines.map((l) => html`${nameOf(l.code)}${l.gross ? `: gross ${money(l.gross)}` : l.capital ? `: capital ${money(l.capital)}` : ''}<br>`)}</dd></div>${f.amend && html`<div><dt>Change</dt><dd>${AMENDMENTS[f.amend.kind]}: ${f.amend.kind === 'line' ? nameOf(f.amend.line) : f.amend.to}${f.amend.kind === 'address' ? `, ${f.amend.barangay}` : ''}</dd></div>`}${f.lastDay && html`<div><dt>Last day</dt><dd>${date(f.lastDay)}</dd></div>`}<div><dt>Documents</dt><dd>${Object.keys(a.docs).length} attached</dd></div></dl>`; };
async function apply(id) {
  if (draft?.id !== id) { step = 0; draft = await get(`/api/my/applications/${id}`); }
  if (!['draft', 'returned'].includes(draft.status)) return go(`#/app/${id}`);
  const flow = FLOW[draft.type];
  const [title, body] = STEPS[flow[step]];
  page(html`<div class="narrow wide"><p class="muted">${TYPES[draft.type].label}${draft.type === 'new' ? '' : `: ${draft.form.businessName}`}</p>${draft.returnNotes.map((n) => html`<div class="note warn"><b>${n.by} asked for a correction</b><p>${n.remarks}</p></div>`)}
    <ol class="progress">${flow.map((k, i) => html`<li class="${i < step ? 'done' : i === step ? 'now' : ''}" ${i === step ? raw('aria-current="step"') : ''}><span>${STEPS[k][0]}</span></li>`)}</ol>
    <h1>${title}</h1><form class="stack" data-form="step" novalidate>${body(draft.form)}<p class="form-error" role="alert" hidden></p><div class="actions between">${step ? html`<button type="button" class="btn ghost" data-act="step-back">${t('Back')}</button>` : html`<span></span>`}<span class="actions"><button type="button" class="btn ghost" data-act="later">${t('Save and finish later')}</button><button class="btn">${step === flow.length - 1 ? t('Send application') : t('Continue')}</button></span></div></form>${draft.status === 'draft' ? html`<p><button class="linkish bad" data-act="discard">Delete this draft</button></p>` : ''}</div>`);
  showKind();
  return undefined;
}
function showKind() { const k = $('[data-kind]')?.value; if (k) for (const d of app.querySelectorAll('[data-for]')) d.hidden = !d.dataset.for.split(' ').includes(k); }
async function saveStep(form) {
  const v = values(form);
  const f = structuredClone(draft.form);
  const key = FLOW[draft.type][step];
  if (key === 'business') Object.assign(f, v);
  if (key === 'lines') f.lines = [...form.querySelectorAll('.line-row')].map((r) => ({ code: $('[name=line]', r).value, capital: $('[name=capital]', r).value || 0 })).filter((l) => l.code);
  if (key === 'gross' || key === 'closing') { f.lines = f.lines.map((l) => ({ ...l, gross: v[`gross:${l.code}`] || 0 })); if (v.employees) f.employees = v.employees; if (v.lastDay) f.lastDay = v.lastDay; }
  if (key === 'change') f.amend = { kind: v.kind, to: v.to, barangay: v.newBarangay, line: v.newLine };
  if (key === 'check') { f.delivery = v.delivery; f.confirm = Boolean(v.confirm); }
  draft = await put(`/api/my/applications/${draft.id}`, { form: f });
}

// ----- One application, its fees and its payment -----
async function application(id) {
  const a = await get(`/api/my/applications/${id}`);
  if (a.status === 'draft') return go(`#/apply/${id}`);
  const office = (r) => html`<li class="${r.status}"><b>${OFFICES[r.office].review}</b><span>${OFFICES[r.office].name}</span><em>${{ pending: 'Reviewing', endorsed: 'Cleared', returned: 'Asked for a correction', disapproved: 'Disapproved' }[r.status]}</em></li>`;
  page(html`<div class="wrap block"><p><a href="#/my">${t('My permits')}</a></p><div class="head"><div><h1>${a.name}</h1><p class="muted">${a.ref}, ${TYPES[a.type].label.toLowerCase()}</p></div>${badge('', STATUSES[a.status].tone, t(STATUSES[a.status].label))}</div>
    ${a.returnNotes.map((n) => html`<div class="note warn"><b>${n.by} asked for a correction</b><p>${n.remarks}</p></div>`)}${a.status === 'returned' ? html`<p><a class="btn" href="#/apply/${a.id}">Correct and send again</a></p>` : ''}
    ${a.permit ? html`<div class="note ok"><b>${a.permit.no} is ready</b><p><a class="btn" href="#/permit/${a.permit.id}">See and print</a></p></div>` : ''}
    <div class="two"><div><h2>Time</h2><p>${clockText(a.clock, !OPEN.includes(a.status))}</p>${a.clock?.running && a.clock.level !== 'late' ? html`<p class="muted">The offices should act by ${date(a.clock.due)}.</p>` : a.clock?.level === 'late' && a.clock.running ? html`<div class="note warn"><b>The time limit has passed</b><p>Ask the BPLO about this application. Under Republic Act No. 11032, Section 10, a complete and fully paid application that is not acted on in time is deemed approved.</p></div>` : ''}
      ${a.reviews.length ? html`<h2>Offices</h2><ul class="offices">${a.reviews.map(office)}</ul>` : ''}${a.inspections.length ? html`<h2>Inspections</h2>${a.inspections.map((i) => html`<p><b>${date(i.date)}</b> ${i.result ? { pass: 'Passed', reinspect: `Correct by ${date(i.result.deadline)}`, fail: 'Failed' }[i.result.recommendation] : 'Scheduled'}${i.result?.findings ? html`<br>${i.result.findings}` : ''}</p>`)}` : ''}<h2>Details</h2>${summary(a)}</div>
      <div>${a.assessment ? html`<h2>Fees</h2>${feeTable(a.assessment)}` : ''}${a.status === 'payment' ? html`<form class="stack note" data-form="pay" data-id="${a.id}"><b>Pay ${money(a.assessment.total)}</b><label class="tick"><input type="radio" name="channel" value="wallet" checked> E-wallet</label><label class="tick"><input type="radio" name="channel" value="bank"> Online bank</label><button class="btn">Make a simulated payment</button><small>No money moves in this prototype. You can also show ${a.assessment.orderNo} at the Treasurer's Office.</small></form>` : ''}${a.payment ? html`<p>${badge('', 'ok', 'Paid')} ${stamp(a.payment.at)}<br>${a.payment.channel}, receipt ${a.payment.receiptNo}</p>` : ''}<h2>History</h2>${timeline(a.history)}</div></div></div>`, '#/my');
  return undefined;
}
async function permit(id) {
  const p = await get(`/api/permits/${id}`);
  page(html`<div class="wrap block paper-page"><div class="actions no-print"><a class="btn ghost" href="#/my">${t('Back')}</a><button class="btn" data-act="print">Print</button><a class="btn ghost" href="/verify/${p.no}">See the public check</a></div>${permitPaper(p, cfg.lgu)}</div>`, '#/my');
}

// ----- Events -----
const showError = (form, err) => { const p = $('.form-error', form); if (!p) return toast(err.message, true); p.hidden = false; p.textContent = err.message; return p.scrollIntoView({ block: 'nearest' }); };
const signedIn = (r) => { user = r.user; if (user.role !== 'applicant') { location.href = '/staff/'; return undefined; } const next = store.get('eboss.next'); store.set('eboss.next', ''); return next === 'new' ? start('new') : go('#/my'); };
const FORMS = {
  async track(v) { location.href = `/verify/${encodeURIComponent(v.no.trim().toUpperCase())}`; },
  async estimate(v) { const r = await post('/api/public/estimate', v); mount($('#estimate'), html`<div class="two estimate-out"><div><h3>Prepare these</h3><ul class="ticks">${r.requirements.map((x) => html`<li>${x.label}${x.required ? '' : ' (if you have one)'}</li>`)}</ul><p>${COMPLEXITY[r.complexity].label}: up to ${r.days} working days.</p></div><div><h3>Estimated fees</h3>${feeTable(r)}<p class="muted">An estimate only. Regulatory fees are samples; the assessor sets the final amount.</p></div></div>`); },
  async signin(v) { signedIn(await post('/api/auth/login', v)); },
  async register(v) {
    const r = await post('/api/auth/register', v);
    ask({ title: 'Enter your code', button: 'Confirm', body: html`<p>The real system will text this code. In the prototype it is <b class="code">${r.demoCode}</b>.</p><label>Code<input name="code" inputmode="numeric" maxlength="6" required></label>`, save: async (x) => signedIn(await post('/api/auth/confirm', { pendingId: r.pendingId, code: x.code })) });
  },
  async step(v, form) {
    const bad = [...form.querySelectorAll('[required]')].find((i) => !i.closest('[hidden]') && !i.value);
    if (bad) { bad.focus(); throw new Error('Fill in the marked field first.'); }
    await saveStep(form);
    if (step < FLOW[draft.type].length - 1) { step += 1; await apply(draft.id); $('h1')?.scrollIntoView({ block: 'nearest' }); return; }
    const a = await post(`/api/my/applications/${draft.id}/submit`);
    draft = null;
    toast(`Application sent. Your reference is ${a.ref}.`);
    go(`#/app/${a.id}`);
  },
  async pay(v, form) { await post(`/api/my/applications/${form.dataset.id}/pay`, v); toast('Simulated payment recorded.'); show(); },
};
const ACTS = {
  async logout() { await post('/api/auth/logout'); user = null; go('#/'); },
  async lang() { lang = lang === 'fil' ? 'en' : 'fil'; store.set('eboss.lang', lang); t = translate(lang); show(); },
  async print() { window.print(); },
  async 'add-line'() { const d = document.createElement('div'); mount(d, lineRow()); $('#lines').append(d.firstElementChild); },
  async 'drop-line'(b) { b.closest('.line-row').remove(); },
  async 'step-back'() { await saveStep($('[data-form=step]')); step -= 1; await apply(draft.id); },
  async later() { await saveStep($('[data-form=step]')); draft = null; toast('Saved. You can finish it from My permits.'); go('#/my'); },
  async discard() { ask({ title: 'Delete this draft?', button: 'Delete draft', danger: true, body: html`<p>What you typed and attached is removed.</p>`, save: async () => { await api('DELETE', `/api/my/applications/${draft.id}`); draft = null; go('#/my'); } }); },
};
app.addEventListener('submit', async (e) => { const f = e.target.closest('[data-form]'); if (!f) return; e.preventDefault(); const b = $('button.btn:not([type=button])', f); if (b) b.disabled = true; try { await FORMS[f.dataset.form](values(f), f); } catch (err) { showError(f, err); } finally { if (b) b.disabled = false; } });
app.addEventListener('click', (e) => { const b = e.target.closest('[data-act],[data-start],[data-display]'); if (!b) return; if (b.dataset.display) toggleDisplay(b.dataset.display); else if (b.dataset.start) start(b.dataset.start, b.dataset.biz); else guard(ACTS[b.dataset.act])(b); });
app.addEventListener('change', guard(async (e) => {
  if (e.target.matches('[data-kind]')) showKind();
  if (e.target.name === 'type' && $('#est-label')) $('#est-label').textContent = t(e.target.value === 'new' ? 'Capital' : 'Gross sales last year');
  if (e.target.dataset.doc && e.target.files[0]) { draft = await post(`/api/my/applications/${draft.id}/files`, { requirement: e.target.dataset.doc, ...(await readFile(e.target.files[0])) }); toast('Attached.'); await apply(draft.id); }
}));

const show = guard(async () => {
  const [, name = '', id] = location.hash.split('/');
  const priv = { my: mine, apply, app: application, permit };
  try {
    if (priv[name]) { if (!user) return go('#/signin'); if (name !== 'apply') draft = null; await priv[name](id); } else ({ guide, signin, register }[name] || home)();
  } catch (err) {
    if (err.status === 401) { user = null; toast('Please sign in again.'); return go('#/signin'); }
    page(html`<div class="narrow"><h1>This page could not be opened</h1><p>${err.message}</p><p><a href="#/my">Go to My permits</a></p></div>`);
  }
  return undefined;
});
window.addEventListener('hashchange', () => { if (location.hash === '#main') return; show(); window.scrollTo(0, 0); });
guard(async () => { [cfg, { user }] = await Promise.all([get('/api/public/config'), get('/api/auth/me')]); if (user && user.role !== 'applicant') user = null; await show(); })();

// The API: every address, who may use it, and what it does. Rules shared with the browser are in shared/.
import { createHash, randomInt } from 'node:crypto';
import { LGU } from '../shared/lgu.js';
import { ROLES, can } from '../shared/roles.js';
import { TYPES, STATUSES, OPEN, OFFICES, REVIEWERS, COMPLEXITY, AMENDMENTS, routeKey, readClock, startClock, stopClock, ymd } from '../shared/workflow.js';
import { assess, round2, CATEGORIES } from '../shared/fees.js';
import { LINES, OWNERSHIP, CHECKLIST, lineOf, requirementsFor, complexityOf } from '../shared/catalog.js';
import { HttpError, fail, text, need, newId, amount, csv } from './util.js';
import { hashPassword, verifyPassword, createSessions, createLock, cookie, parseCookies, COOKIE } from './auth.js';
import { createRateLimiter, clientIp } from './ratelimit.js';
import { createAudit } from './audit.js';
import { seedDemo } from './demo.js';
import { memoryDb } from './db.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MOBILE = /^(\+63|0)9\d{9}$/;
const MAX_FILE = 5 * 1024 * 1024;
const MAX_FILES = 600; // a prototype is not a file store
const MAX_APPS = 3000;

// What a file is, by its first bytes; its name and claimed type are not believed.
export function sniff(b) {
  if (b.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  return null;
}

export function createApi(db, { clock = () => new Date(), secure = false } = {}) {
  const sessions = createSessions(() => clock().getTime());
  const lock = createLock(() => clock().getTime());
  const audit = createAudit(db, clock);
  const limits = createRateLimiter({ all: { limit: 300, windowMs: 60e3 }, signin: { limit: 30, windowMs: 60e3 }, register: { limit: 10, windowMs: 3600e3 }, verify: { limit: 60, windowMs: 60e3 } });
  const pending = new Map(); // registrations waiting for their one-time code
  const today = () => ymd(clock());
  const now = () => clock().toISOString();
  const D = () => db.data;
  const S = () => db.data.settings;
  const routes = [];
  const route = (method, path, allow, fn) => routes.push({ method, parts: path.split('/').slice(1), allow, fn });

  // ----- Helpers -----
  const publicUser = (u) => u && ({ id: u.id, name: u.name, username: u.username, email: u.email, mobile: u.mobile, role: u.role, office: u.office || ROLES[u.role].office || '', permissions: ROLES[u.role].permissions, roleLabel: ROLES[u.role].label });
  const nextNo = (series) => {
    const y = today().slice(0, 4);
    const key = `${series}-${y}`;
    D().counters[key] = (D().counters[key] || 0) + 1;
    return `${series}-${y}-${String(D().counters[key]).padStart(5, '0')}`;
  };
  const findApp = (id) => D().applications.find((a) => a.id === id) || fail(404, 'No such application.');
  const staffApp = (id) => { const a = findApp(id); return a.status === 'draft' ? fail(404, 'No such application.') : a; };
  const ownApp = (id, user) => { const a = findApp(id); return a.ownerId === user.id ? a : fail(404, 'No such application.'); };
  const expect = (app, ...statuses) => statuses.includes(app.status) || fail(409, `This application is "${STATUSES[app.status].label}" now, so that step is not available. Reload the page.`);
  const history = (app, user, action, note = '', visible = true) => app.history.push({ at: now(), by: user?.name || 'System', office: user?.role === 'applicant' ? 'Applicant' : OFFICES[user?.office || ROLES[user?.role]?.office]?.short || ROLES[user?.role]?.label || '', action, note, visible });
  const log = (user, action, record, detail) => audit.record(user, action, record, detail);
  // The prototype has no e-mail or SMS account: messages go to the outbox page, marked as not sent.
  const notify = (app, title, body) => {
    const owner = D().users.find((u) => u.id === app.ownerId);
    D().notices.push({ id: newId(), userId: app.ownerId, appId: app.id, at: now(), title, body, read: false });
    for (const [channel, to] of [['E-mail', owner?.email], ['SMS', owner?.mobile]]) if (to) D().outbox.push({ id: newId(), at: now(), channel, to, title, body, ref: app.ref });
    if (D().outbox.length > 4000) D().outbox.splice(0, 1000);
  };
  const clockOf = (app) => readClock(app.clock, today(), S().holidays);
  const permitStatus = (p) => (p.status === 'active' && p.validUntil && p.validUntil < today() ? 'expired' : p.status);
  // The permits a business holds, and the year it may renew for now: this year's if it has none, or next
  // year's in December. None while its latest permit is suspended or revoked.
  const permitsOf = (b) => D().permits.filter((p) => p.businessId === b.id && p.kind === 'permit');
  const inForce = (b) => permitsOf(b).filter((p) => permitStatus(p) === 'active');
  const blocked = (b) => permitsOf(b).filter((p) => p.status !== 'replaced').at(-1);
  const barred = (b) => ['suspended', 'revoked'].includes(blocked(b)?.status) || inForce(b).length < permitsOf(b).filter((p) => ['active', 'suspended'].includes(p.status) && p.validUntil >= today()).length;
  const renewalYear = (b) => {
    const y = Number(today().slice(0, 4));
    if (barred(b)) return null;
    const holds = (year) => inForce(b).some((p) => p.validUntil >= `${year}-12-31`);
    return today().slice(5, 7) === '12' ? (holds(y + 1) ? null : y + 1) : holds(y) ? null : y;
  };
  // What is due under the fees in effect today; a table saved for a later date takes over on that date.
  const feesNow = () => { if (S().nextFees && S().nextFees.effectivity <= today()) { S().fees = S().nextFees; S().nextFees = null; } return S().fees; };
  const classOf = (a) => complexityOf([...a.form.lines, ...(a.form.amend?.kind === 'line' && a.form.amend.line ? [{ code: a.form.amend.line }] : [])]);
  const reviewsFor = (a) => (S().routing[routeKey(a)] || []).map((office) => ({ office, status: 'pending', remarks: '', certNo: '', by: '', at: null }));
  const lineNames = (lines) => lines.map((l) => lineOf(l.code)?.name || l.code).join(', ');
  const brief = (a) => ({ id: a.id, ref: a.ref, type: a.type, status: a.status, name: a.form.businessName || 'Untitled', barangay: a.form.barangay, lines: lineNames(a.form.lines), submittedAt: a.submittedAt, updatedAt: a.updatedAt, complexity: a.complexity, clock: clockOf(a), year: a.year, waiting: a.reviews.filter((r) => r.status === 'pending').map((r) => r.office), total: a.assessment?.total ?? null });
  const filesOf = (a) => Object.fromEntries(Object.entries(a.docs).map(([k, id]) => { const f = D().files.find((x) => x.id === id); return [k, f && { id: f.id, name: f.name, type: f.type, size: f.size }]; }).filter(([, f]) => f));
  const full = (a, staff) => ({
    ...brief(a), form: a.form, docs: filesOf(a), requirements: requirementsFor({ type: a.type, lines: a.form.lines }, S().requirements),
    reviews: a.reviews, assessment: staff || a.assessment?.issuedAt ? a.assessment : null, payment: a.payment, returnNotes: a.status === 'returned' ? a.returnNotes : [],
    history: a.history.filter((h) => staff || h.visible), permit: D().permits.find((p) => p.applicationId === a.id) || null,
    inspections: D().inspections.filter((i) => i.applicationId === a.id).map((i) => (staff ? i : { id: i.id, date: i.date, status: i.status, result: i.result && { recommendation: i.result.recommendation, deadline: i.result.deadline, findings: i.result.findings } })),
    owner: staff ? (({ name, email, mobile }) => ({ name, email, mobile }))(D().users.find((u) => u.id === a.ownerId) || {}) : undefined,
  });
  const dropFile = (id) => { if (id) { D().files = D().files.filter((f) => f.id !== id); db.dropFile(id); } };
  const storeFile = (user, body, appId, imageOnly = false) => {
    if (D().files.length >= MAX_FILES) fail(507, 'This prototype has reached its limit of stored files. An administrator can reset the demo data.');
    const raw = String(body.data || '').replace(/^data:[^,]*,/, '');
    const bytes = Buffer.from(raw, 'base64');
    if (!bytes.length) fail(400, 'The file is empty.');
    if (bytes.length > MAX_FILE) fail(413, 'The file is larger than 5 MB.');
    const type = sniff(bytes) || fail(400, 'Only PDF, JPG and PNG files are accepted.');
    if (imageOnly && !type.startsWith('image/')) fail(400, 'The photo must be a JPG or PNG.');
    const f = { id: newId(), appId, name: text(body.name, 120).replace(/[\\/"]/g, '_') || 'file', type, size: bytes.length, by: user.id, at: now() };
    db.putFile(f.id, bytes);
    D().files.push(f);
    return f;
  };

  // The form, field by field; nothing the server does not name is kept.
  function readForm(type, b, business) {
    const base = business || {};
    const locked = Boolean(business);
    const lines = locked
      ? base.lines.map((l) => ({ code: l.code, capital: l.capital || 0, gross: amount((Array.isArray(b.lines) ? b.lines : []).find((x) => x?.code === l.code)?.gross || 0, 'Gross sales') }))
      : (Array.isArray(b.lines) ? b.lines : []).slice(0, 8).filter((l) => lineOf(l?.code)).map((l) => ({ code: l.code, capital: amount(l.capital || 0, 'Capital'), gross: 0 }));
    const form = {
      businessName: locked ? base.name : text(b.businessName, 120), tradeName: locked ? base.tradeName : text(b.tradeName, 120),
      ownership: locked ? base.ownership : (OWNERSHIP[b.ownership] ? b.ownership : 'sole'), registrationNo: locked ? base.registrationNo : text(b.registrationNo, 40),
      ownerName: locked ? base.ownerName : text(b.ownerName, 120), barangay: locked ? base.barangay : (LGU.barangays.includes(b.barangay) ? b.barangay : ''), address: locked ? base.address : text(b.address, 200),
      area: amount(b.area || base.area || 0, 'Floor area', 1e6), employees: Math.round(amount(b.employees ?? base.employees ?? 0, 'Number of workers', 1e5)),
      lines: lines.filter((l, i) => lines.findIndex((x) => x.code === l.code) === i), delivery: b.delivery === 'courier' ? 'courier' : 'pickup', confirm: Boolean(b.confirm),
    };
    if (type === 'amendment') {
      const kind = AMENDMENTS[b.amend?.kind] ? b.amend.kind : 'name';
      form.amend = { kind, to: text(b.amend?.to, 200), barangay: LGU.barangays.includes(b.amend?.barangay) ? b.amend.barangay : '', line: lineOf(b.amend?.line) ? b.amend.line : '' };
    }
    if (type === 'retirement') form.lastDay = /^\d{4}-\d{2}-\d{2}$/.test(b.lastDay) ? b.lastDay : '';
    return form;
  }
  function checkComplete(a) {
    const f = a.form;
    need(f.businessName, 'Business name');
    need(f.ownerName, "Owner's name");
    need(f.barangay, 'Barangay');
    need(f.address, 'Address');
    if (!f.lines.length) fail(400, 'Choose at least one line of business.');
    if (a.type === 'new' && f.lines.some((l) => !(l.capital > 0))) fail(400, 'Enter the capital for each line of business.');
    if (a.type === 'renewal' && !f.lines.some((l) => l.gross > 0)) fail(400, 'Enter gross sales for the past year.');
    if (a.type === 'amendment' && !(f.amend.kind === 'line' ? f.amend.line : f.amend.to)) fail(400, 'Enter the new details for the change.');
    if (a.type === 'amendment' && f.amend.kind === 'address' && !f.amend.barangay) fail(400, 'Choose the new barangay.');
    if (a.type === 'retirement') need(f.lastDay, 'Last day of business');
    const missing = requirementsFor({ type: a.type, lines: f.lines }, S().requirements).filter((r) => r.required && !a.docs[r.id]);
    if (missing.length) fail(400, `Still needed: ${missing.map((r) => r.label).join('; ')}.`);
    if (!f.confirm) fail(400, 'Tick the box to confirm the details are true.');
  }

  // ----- Moving an application along -----
  const feeLines = (a) => a.form.lines.map((l) => { const c = lineOf(l.code); return { ...l, category: c.category, essential: c.essential }; });
  function toAssessment(a) {
    const paid = a.type === 'retirement' ? D().applications.filter((x) => x.businessId === a.businessId && x.type === 'renewal' && x.year === a.year && x.payment).flatMap((x) => x.assessment.items).filter((i) => i.kind === 'tax').reduce((s, i) => s + i.amount, 0) : 0;
    // Late or not goes by the day it was filed: time the offices take is not the owner's delay.
    a.assessment = { ...assess({ type: a.type, lines: feeLines(a), fees: feesNow(), today: ymd(new Date(a.submittedAt)), year: a.year, taxPaid: paid }), adjustments: [], issuedAt: null };
    a.status = 'assessment';
  }
  const placeKey = (f) => JSON.stringify([f.barangay, f.address, f.lines.map((l) => l.code), f.amend]);
  const retotal = (as) => { as.total = Math.max(0, round2([...as.items, ...as.adjustments].reduce((s, i) => s + i.amount, 0))); };
  function markPaid(a, user, payment) {
    a.payment = { ...payment, amount: a.assessment.total, at: now(), by: user.name };
    a.status = 'approval';
    startClock(a.clock, today());
    history(a, user, 'Payment received', `₱${a.assessment.total.toLocaleString('en-PH', { minimumFractionDigits: 2 })}, ${payment.channel}, receipt ${payment.receiptNo}`);
    log(user, 'Payment recorded', a.ref, `${payment.channel} ${payment.receiptNo} ${a.assessment.total}`);
    notify(a, 'Payment received', `We received your payment for ${a.form.businessName}. It is now with the Mayor for approval.`);
  }
  function release(a, user) {
    let b = D().businesses.find((x) => x.id === a.businessId);
    if (a.type === 'new') a.year = Number(today().slice(0, 4)); // signed after New Year, it runs to the end of the new year
    if (a.type === 'amendment' && (barred(b) || !inForce(b).length)) fail(409, 'This business has no permit in force to change.');
    // A change keeps the date already paid for, which in December may be next year's.
    const until = a.type === 'amendment' ? inForce(b).map((p) => p.validUntil).sort().at(-1) : `${a.year}-12-31`;
    const f = a.form;
    if (a.type === 'new') {
      b = { id: newId(), no: nextNo('BIN'), ownerId: a.ownerId, status: 'active', since: today(), name: f.businessName, tradeName: f.tradeName, ownership: f.ownership, registrationNo: f.registrationNo, ownerName: f.ownerName, barangay: f.barangay, address: f.address, area: f.area, employees: f.employees, lines: f.lines };
      D().businesses.push(b);
      a.businessId = b.id;
    } else if (a.type === 'renewal') Object.assign(b, { lines: f.lines, employees: f.employees, area: f.area });
    else if (a.type === 'amendment') {
      const { kind, to, barangay, line } = f.amend;
      if (kind === 'name') b.name = to;
      if (kind === 'ownership') b.ownerName = to;
      if (kind === 'address') Object.assign(b, { address: to, barangay });
      if (kind === 'line' && !b.lines.some((l) => l.code === line)) b.lines = [...b.lines, { code: line, capital: 0, gross: 0 }];
    } else b.status = 'retired';
    // A renewal is for a new year, so this year's permit stays; a change or closure replaces what is active.
    if (a.type === 'amendment' || a.type === 'retirement') for (const p of D().permits) if (p.businessId === b.id && p.status === 'active') { p.status = a.type === 'amendment' ? 'replaced' : 'retired'; p.statusNote = a.ref; }
    const closure = a.type === 'retirement';
    const at = now();
    const p = {
      id: newId(), no: nextNo(closure ? 'CC' : 'BP'), kind: closure ? 'closure' : 'permit', status: closure ? 'closed' : 'active', businessId: b.id, applicationId: a.id, ownerId: b.ownerId,
      name: b.name, tradeName: b.tradeName, ownerName: b.ownerName, barangay: b.barangay, address: b.address, lines: lineNames(b.lines), businessNo: b.no, issuedAt: today(), validUntil: closure ? null : until,
      signature: { name: user.name, role: 'Municipal Mayor', at },
    };
    // Ties the signature to what was signed: any later change to these details gives another code.
    p.signature.code = createHash('sha256').update([p.no, p.name, p.ownerName, p.address, p.lines, p.validUntil, user.id, at].join('|')).digest('hex').slice(0, 16).toUpperCase().replace(/(.{4})(?=.)/g, '$1-');
    D().permits.push(p);
    a.status = 'released';
    stopClock(a.clock, today());
    history(a, user, closure ? 'Certificate of closure signed and released' : 'Permit signed and released', p.no);
    log(user, 'Permit released', a.ref, p.no);
    notify(a, closure ? 'Your certificate of closure is ready' : 'Your permit is ready', `${p.no} for ${b.name} can be downloaded now.`);
  }

  // ----- Public -----
  route('GET', '/api/public/config', null, () => ({ lgu: LGU, lines: LINES, ownership: OWNERSHIP, requirements: S().requirements, categories: CATEGORIES }));
  route('POST', '/api/public/estimate', null, ({ body }) => {
    const type = ['new', 'renewal'].includes(body.type) ? body.type : 'new';
    const line = lineOf(body.line) || fail(400, 'Choose a line of business.');
    const value = amount(body.value, type === 'new' ? 'Capital' : 'Gross sales');
    const year = Number(today().slice(0, 4)) + 1; // on time, so without penalties
    return { ...assess({ type, lines: [{ ...line, capital: value, gross: value }], fees: feesNow(), today: today(), year }), requirements: requirementsFor({ type, lines: [line] }, S().requirements), complexity: line.complexity, days: COMPLEXITY[line.complexity].days };
  });
  route('GET', '/api/public/verify/:no', null, ({ params, req }) => {
    limits.hit('verify', clientIp(req));
    const p = D().permits.find((x) => x.no === params.no.toUpperCase());
    // Only what the municipality agreed to publish: never the owner's name, contact or exact address.
    return p ? { found: true, no: p.no, kind: p.kind, status: permitStatus(p), name: p.name, tradeName: p.tradeName, lines: p.lines, barangay: p.barangay, issuedAt: p.issuedAt, validUntil: p.validUntil } : { found: false };
  });

  // ----- Accounts -----
  const signedIn = (user) => ({ data: { user: publicUser(user) }, headers: { 'Set-Cookie': cookie(COOKIE, sessions.create(user.id), { secure }) } });
  route('GET', '/api/auth/me', null, ({ user }) => ({ user: publicUser(user) || null }));
  route('POST', '/api/auth/login', null, async ({ body, req }) => {
    limits.hit('signin', clientIp(req));
    const name = text(body.username, 120).toLowerCase();
    lock.check(name);
    const u = D().users.find((x) => x.active && (x.username === name || x.email?.toLowerCase() === name));
    if (!(await verifyPassword(String(body.password ?? '').slice(0, 200), u?.password))) {
      lock.fail(name);
      log(null, 'Sign-in failed', name);
      fail(401, 'The e-mail or password is not right.');
    }
    lock.reset(name);
    log(u, 'Signed in', u.username);
    return { raw: signedIn(u) };
  });
  route('POST', '/api/auth/logout', null, ({ user, token }) => {
    if (user) log(user, 'Signed out', user.username);
    sessions.destroy(token);
    return { raw: { data: { ok: true }, headers: { 'Set-Cookie': cookie(COOKIE, '', { secure }) } } };
  });
  route('POST', '/api/auth/register', null, async ({ body, req }) => {
    limits.hit('register', clientIp(req));
    const name = need(text(body.name, 120), 'Your name');
    const email = text(body.email, 120).toLowerCase();
    if (!EMAIL.test(email)) fail(400, 'Enter a valid e-mail address.');
    const mobile = text(body.mobile, 20).replace(/[\s-]/g, '');
    if (!MOBILE.test(mobile)) fail(400, 'Enter a mobile number such as 0917 123 4567.');
    const password = String(body.password || '');
    if (password.length < 8 || password.length > 128) fail(400, 'The password needs at least 8 characters.');
    if (D().users.some((u) => u.email === email || u.username === email)) fail(409, 'An account with this e-mail already exists. Sign in instead.');
    const id = newId();
    const code = String(randomInt(0, 1e6)).padStart(6, '0');
    if (pending.size > 500) pending.clear();
    pending.set(id, { name, email, mobile, password: await hashPassword(password), code, tries: 0, until: clock().getTime() + 600e3 });
    // demoCode: no SMS account yet, so the prototype shows the code instead of texting it.
    return { pendingId: id, demoCode: code };
  });
  route('POST', '/api/auth/confirm', null, ({ body }) => {
    const p = pending.get(String(body.pendingId));
    if (!p || p.until < clock().getTime()) fail(400, 'The code has expired. Register again.');
    if (String(body.code).trim() !== p.code) {
      p.tries += 1;
      if (p.tries >= 5) pending.delete(String(body.pendingId));
      fail(400, 'That code is not right.');
    }
    pending.delete(String(body.pendingId));
    if (D().users.some((u) => u.email === p.email)) fail(409, 'An account with this e-mail already exists.');
    const u = { id: newId(), username: p.email, email: p.email, mobile: p.mobile, name: p.name, role: 'applicant', password: p.password, active: true, createdAt: now() };
    D().users.push(u);
    log(u, 'Account created', u.username);
    return { raw: signedIn(u) };
  });

  // ----- Applicants -----
  const applicant = (u) => u.role === 'applicant';
  route('GET', '/api/my', applicant, ({ user }) => {
    const mine = D().applications.filter((a) => a.ownerId === user.id);
    return {
      applications: mine.map(brief).sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1)),
      businesses: D().businesses.filter((b) => b.ownerId === user.id).map((b) => {
        const permits = permitsOf(b);
        const best = permits.filter((p) => ['active', 'suspended'].includes(p.status)).sort((x, y) => (y.validUntil > x.validUntil ? 1 : -1))[0];
        const days = best ? Math.round((new Date(best.validUntil) - new Date(today())) / 864e5) : null;
        return { ...b, lineNames: lineNames(b.lines), permit: best && { id: best.id, no: best.no, validUntil: best.validUntil, status: permitStatus(best) }, renewSoon: b.status === 'active' && renewalYear(b) !== null, canChange: b.status === 'active' && inForce(b).length > 0 && !barred(b),  daysLeft: days, open: mine.find((a) => a.businessId === b.id && (OPEN.includes(a.status) || a.status === 'draft'))?.id || null };
      }),
      notices: D().notices.filter((n) => n.userId === user.id).slice(-20).reverse(),
    };
  });
  route('POST', '/api/my/notices/read', applicant, ({ user }) => { for (const n of D().notices) if (n.userId === user.id) n.read = true; return { ok: true }; });
  route('POST', '/api/my/applications', applicant, ({ user, body }) => {
    const type = TYPES[body.type] ? body.type : fail(400, 'Choose what you are applying for.');
    if (D().applications.length >= MAX_APPS) fail(507, 'This prototype has reached its limit of applications.');
    let business = null;
    if (type !== 'new') {
      business = D().businesses.find((b) => b.id === body.businessId && b.ownerId === user.id && b.status === 'active') || fail(404, 'No such business.');
      const open = D().applications.find((a) => a.businessId === business.id && (OPEN.includes(a.status) || a.status === 'draft'));
      if (open) fail(409, `${business.name} already has an application in progress${open.ref ? ` (${open.ref})` : ''}.`);
    }
    const year = type === 'renewal' ? renewalYear(business) : Number(today().slice(0, 4));
    if (type !== 'new' && type !== 'retirement' && barred(business)) fail(409, 'The permit of this business is suspended or revoked. Settle that with the BPLO first.');
    if (!year) fail(409, 'This business is already renewed. Renewal for the next year opens on 1 December.');
    if (type === 'amendment' && !inForce(business).length) fail(409, 'This business has no permit in force to change. Renew it first.');
    const a = { id: newId(), ref: null, type, status: 'draft', ownerId: user.id, businessId: business?.id || null, year, form: readForm(type, body.form || {}, business), docs: {}, reviews: [], clock: { limit: 0, extended: 0, runs: [] }, assessment: null, payment: null, complexity: null, submittedAt: null, createdAt: now(), updatedAt: now(), history: [] };
    D().applications.push(a);
    return full(a, false);
  });
  route('GET', '/api/my/applications/:id', applicant, ({ user, params }) => full(ownApp(params.id, user), false));
  route('PUT', '/api/my/applications/:id', applicant, ({ user, params, body }) => {
    const a = ownApp(params.id, user);
    expect(a, 'draft', 'returned');
    a.form = readForm(a.type, body.form || {}, a.businessId ? D().businesses.find((b) => b.id === a.businessId) : null);
    a.updatedAt = now();
    return full(a, false);
  });
  route('DELETE', '/api/my/applications/:id', applicant, ({ user, params }) => {
    const a = ownApp(params.id, user);
    expect(a, 'draft');
    for (const id of Object.values(a.docs)) dropFile(id);
    D().applications = D().applications.filter((x) => x !== a);
    return { ok: true };
  });
  route('POST', '/api/my/applications/:id/files', applicant, ({ user, params, body }) => {
    const a = ownApp(params.id, user);
    expect(a, 'draft', 'returned');
    if (!S().requirements.some((r) => r.id === body.requirement)) fail(400, 'Unknown requirement.');
    const before = a.docs[body.requirement];
    a.docs[body.requirement] = storeFile(user, body, a.id).id;
    dropFile(before);
    a.updatedAt = now();
    return full(a, false);
  });
  route('POST', '/api/my/applications/:id/submit', applicant, ({ user, params }) => {
    const a = ownApp(params.id, user);
    expect(a, 'draft', 'returned');
    checkComplete(a);
    const again = a.status === 'returned';
    a.ref ||= nextNo('APP');
    a.submittedAt ||= now();
    const waiting = a.reviews.filter((r) => r.status === 'returned');
    if (again && a.clock.runs.length) {
      // A different place or line of business is a different thing to clear, so every office looks again.
      const changed = placeKey(a.form) !== a.reviewed;
      a.reviewed = placeKey(a.form);
      if (changed) {
        const rank = Object.keys(COMPLEXITY);
        if (rank.indexOf(classOf(a)) > rank.indexOf(a.complexity)) a.complexity = classOf(a);
        a.clock.limit = Math.max(a.clock.limit, COMPLEXITY[a.complexity].days);
        a.reviews = reviewsFor(a);
      } else for (const r of waiting) Object.assign(r, { status: 'pending', by: '', at: null });
      if (changed) history(a, null, 'Place or line of business changed: all offices review again');
      a.status = 'review';
      startClock(a.clock, today());
    } else { a.status = 'submitted'; a.complexity = classOf(a); }
    a.returnNotes = [];
    history(a, user, again ? 'Sent again after corrections' : 'Application submitted');
    log(user, again ? 'Application resubmitted' : 'Application submitted', a.ref, TYPES[a.type].label);
    notify(a, again ? 'Corrections received' : 'Application received', `${a.ref} for ${a.form.businessName} was received by the BPLO.`);
    return full(a, false);
  });
  route('POST', '/api/my/applications/:id/pay', applicant, ({ user, params, body }) => {
    const a = ownApp(params.id, user);
    expect(a, 'payment');
    const channel = { bank: 'Online bank (simulated)', wallet: 'E-wallet (simulated)' }[body.channel] || fail(400, 'Choose how to pay.');
    markPaid(a, user, { channel, receiptNo: nextNo('ER'), online: true });
    return full(a, false);
  });

  // ----- Files -----
  route('GET', '/api/files/:id', (u) => Boolean(u), ({ user, params }) => {
    const f = D().files.find((x) => x.id === params.id);
    const a = f && D().applications.find((x) => x.id === f.appId);
    const mine = a?.ownerId === user.id;
    const staff = a && a.status !== 'draft' && (can(user, 'apps.view') || (f.inspection && can(user, 'inspections.view')));
    if (!f || !(mine && !f.inspection) && !staff) fail(404, 'No such file.');
    const bytes = db.getFile(f.id) || fail(404, 'The file is missing.');
    return { raw: { bytes, type: f.type, headers: { 'Content-Disposition': `${f.type.startsWith('image/') ? 'inline' : 'attachment'}; filename="${f.name.replace(/[^\x20-\x7e]/g, '_')}"`, 'Content-Security-Policy': "default-src 'none'; sandbox" } } };
  });
  route('GET', '/api/permits/:id', (u) => Boolean(u), ({ user, params }) => {
    const p = D().permits.find((x) => x.id === params.id);
    if (!p || !(p.ownerId === user.id || can(user, 'permits.view') || can(user, 'apps.view'))) fail(404, 'No such permit.');
    return { ...p, status: permitStatus(p) };
  });

  // ----- Offices -----
  const perm = (p) => (u) => can(u, p);
  const mineToDo = (u, a) => (u.role === 'bplo' ? a.status === 'submitted' : u.role === 'reviewer' ? ['review', 'returned'].includes(a.status) && a.reviews.some((r) => r.office === u.office && r.status === 'pending') : u.role === 'assessor' ? a.status === 'assessment' : u.role === 'treasury' ? a.status === 'payment' : u.role === 'mayor' ? a.status === 'approval' : false);
  route('GET', '/api/staff/applications', perm('apps.view'), ({ user, query }) => {
    const all = D().applications.filter((a) => a.status !== 'draft');
    const view = query.get('view') || 'mine';
    const q = text(query.get('q'), 80).toLowerCase();
    const list = all.filter((a) => (view === 'mine' ? mineToDo(user, a) : view === 'open' ? OPEN.includes(a.status) : view === 'late' ? OPEN.includes(a.status) && ['due', 'late'].includes(clockOf(a)?.level) : true)
      && (!q || `${a.ref} ${a.form.businessName} ${a.form.ownerName} ${a.form.barangay}`.toLowerCase().includes(q)));
    const rank = { late: 0, due: 1, half: 2, ok: 3 };
    return {
      items: list.map(brief).sort((x, y) => (rank[x.clock?.level] ?? 4) - (rank[y.clock?.level] ?? 4) || (x.submittedAt > y.submittedAt ? 1 : -1)).slice(0, 300),
      counts: { mine: all.filter((a) => mineToDo(user, a)).length, open: all.filter((a) => OPEN.includes(a.status)).length, late: all.filter((a) => OPEN.includes(a.status) && ['due', 'late'].includes(clockOf(a)?.level)).length, all: all.length },
    };
  });
  route('GET', '/api/staff/applications/:id', perm('apps.view'), ({ params }) => full(staffApp(params.id), true));
  route('POST', '/api/staff/applications/:id/accept', perm('apps.accept'), ({ user, params, body }) => {
    const a = staffApp(params.id);
    expect(a, 'submitted');
    a.complexity = COMPLEXITY[body.complexity] ? body.complexity : a.complexity;
    a.clock = { limit: COMPLEXITY[a.complexity].days, extended: 0, runs: [] };
    startClock(a.clock, today());
    a.reviews = reviewsFor(a);
    a.reviewed = placeKey(a.form);
    if (a.reviews.length) a.status = 'review';
    else toAssessment(a);
    history(a, user, 'Accepted as complete', `${COMPLEXITY[a.complexity].label}: ${a.clock.limit} working days`);
    log(user, 'Application accepted', a.ref, a.complexity);
    notify(a, 'Application accepted', `${a.ref} is complete. The offices have ${a.clock.limit} working days to act on it.`);
    return full(a, true);
  });
  const sendBack = (a, user, remarks) => {
    a.status = 'returned';
    a.returnNotes = [...(a.returnNotes || []), { remarks, by: OFFICES[user.office || ROLES[user.role].office]?.short || '', at: now() }];
    stopClock(a.clock, today());
    history(a, user, 'Returned for correction', remarks);
    log(user, 'Application returned', a.ref, remarks);
    notify(a, 'Action needed on your application', `${a.ref}: ${remarks}`);
  };
  route('POST', '/api/staff/applications/:id/return', perm('apps.accept'), ({ user, params, body }) => {
    const a = staffApp(params.id);
    expect(a, 'submitted');
    sendBack(a, user, need(text(body.remarks, 500), 'What the applicant must correct'));
    return full(a, true);
  });
  route('POST', '/api/staff/applications/:id/review', perm('apps.review'), ({ user, params, body }) => {
    const a = staffApp(params.id);
    expect(a, 'review', 'returned');
    const r = a.reviews.find((x) => x.office === user.office) || fail(403, 'Your office does not review this application.');
    if (r.status !== 'pending') fail(409, 'Your office has already acted on this application.');
    const decision = ['endorsed', 'returned', 'disapproved'].includes(body.decision) ? body.decision : fail(400, 'Choose a decision.');
    const remarks = text(body.remarks, 500);
    if (decision !== 'endorsed') need(remarks, 'A reason');
    if (decision === 'endorsed' && D().inspections.some((i) => i.applicationId === a.id && i.office === r.office && (i.status === 'scheduled' || (i.status === 'done' && i.result.recommendation !== 'pass')))) fail(409, 'This business has not passed your inspection yet. Record a passed visit before endorsing it.');
    Object.assign(r, { status: decision, remarks, certNo: text(body.certNo, 40), by: user.name, at: now() });
    if (decision === 'returned') sendBack(a, user, remarks);
    else if (decision === 'disapproved') {
      a.status = 'disapproved';
      stopClock(a.clock, today());
      history(a, user, 'Disapproved', remarks);
      log(user, 'Application disapproved', a.ref, remarks);
      notify(a, 'Application disapproved', `${a.ref}: ${remarks}`);
    } else {
      history(a, user, `${OFFICES[r.office].review} endorsed`, remarks);
      log(user, 'Application endorsed', a.ref, r.office);
      if (a.reviews.every((x) => x.status === 'endorsed')) toAssessment(a);
    }
    return full(a, true);
  });
  route('POST', '/api/staff/applications/:id/extend', perm('apps.extend'), ({ user, params, body }) => {
    const a = staffApp(params.id);
    if (!OPEN.includes(a.status) || !a.clock.limit) fail(409, 'The processing time is not running.');
    if (a.clock.extended) fail(409, 'The time was already extended once, which is all the law allows.');
    if (clockOf(a).level === 'late') fail(409, 'The time has already lapsed, so it cannot be extended.');
    const reason = need(text(body.reason, 500), 'A reason');
    a.clock.extended = a.clock.limit;
    history(a, user, `Processing time extended by ${a.clock.limit} working days`, reason);
    log(user, 'Processing time extended', a.ref, reason);
    notify(a, 'Processing time extended', `${a.ref}: ${reason}`);
    return full(a, true);
  });
  route('POST', '/api/staff/applications/:id/adjust', perm('apps.assess'), ({ user, params, body }) => {
    const a = staffApp(params.id);
    expect(a, 'assessment');
    const value = Number(body.amount);
    if (!Number.isFinite(value) || value === 0 || Math.abs(value) > 1e9) fail(400, 'Enter an amount to add, or a minus amount to take off.');
    const reason = need(text(body.reason, 300), 'A reason');
    a.assessment.adjustments.push({ id: newId(), label: 'Adjustment', basis: reason, amount: round2(value), by: user.name, at: now(), kind: 'adjustment' });
    retotal(a.assessment);
    history(a, user, 'Assessment adjusted', `${value > 0 ? '+' : ''}${value}: ${reason}`, false);
    log(user, 'Assessment adjusted', a.ref, `${value}: ${reason}`);
    return full(a, true);
  });
  route('POST', '/api/staff/applications/:id/issue', perm('apps.assess'), ({ user, params }) => {
    const a = staffApp(params.id);
    expect(a, 'assessment');
    Object.assign(a.assessment, { issuedAt: now(), orderNo: nextNo('OP'), by: user.name });
    history(a, user, 'Order of payment issued', a.assessment.orderNo);
    log(user, 'Order of payment issued', a.ref, `${a.assessment.orderNo} ${a.assessment.total}`);
    if (a.assessment.total === 0) { a.status = 'approval'; notify(a, 'Nothing to pay', `${a.ref} has no fees due and is with the Mayor for approval.`); } else {
      a.status = 'payment';
      stopClock(a.clock, today());
      notify(a, 'Your fees are ready', `${a.ref}: ₱${a.assessment.total.toLocaleString('en-PH', { minimumFractionDigits: 2 })} is due. Pay online or at the Treasurer's Office.`);
    }
    return full(a, true);
  });
  route('POST', '/api/staff/applications/:id/collect', perm('apps.collect'), ({ user, params, body }) => {
    const a = staffApp(params.id);
    expect(a, 'payment');
    const no = need(text(body.receiptNo, 30), 'Official receipt number').toUpperCase();
    if (D().applications.some((x) => x.payment?.receiptNo === no)) fail(409, `Receipt ${no} was already used.`);
    if (amount(body.amount, 'Amount received') !== a.assessment.total) fail(400, `The amount must be the full ₱${a.assessment.total.toLocaleString('en-PH', { minimumFractionDigits: 2 })}.`);
    markPaid(a, user, { channel: 'Counter', receiptNo: no, online: false });
    return full(a, true);
  });
  route('POST', '/api/staff/applications/:id/approve', perm('apps.approve'), ({ user, params, body }) => {
    const a = staffApp(params.id);
    expect(a, 'approval');
    if (body.decision === 'approve') release(a, user);
    else {
      const remarks = need(text(body.remarks, 500), 'A reason');
      a.status = 'disapproved';
      stopClock(a.clock, today());
      history(a, user, 'Disapproved by the Mayor', remarks);
      log(user, 'Application disapproved', a.ref, remarks);
      notify(a, 'Application disapproved', `${a.ref}: ${remarks}`);
    }
    return full(a, true);
  });

  // ----- Inspections -----
  const showInspection = (i) => { const a = D().applications.find((x) => x.id === i.applicationId); return { ...i, ref: a.ref, name: a.form.businessName, barangay: a.form.barangay, address: a.form.address, lines: lineNames(a.form.lines), inspector: D().users.find((u) => u.id === i.inspectorId)?.name || '' }; };
  route('GET', '/api/staff/inspections', perm('inspections.view'), ({ user }) => D().inspections.filter((i) => (user.role === 'inspector' ? i.inspectorId === user.id : user.role === 'reviewer' ? i.office === user.office : true)).map(showInspection).sort((a, b) => (a.status === b.status ? (a.date > b.date ? 1 : -1) : a.status === 'scheduled' ? -1 : 1)));
  route('GET', '/api/staff/inspectors', perm('inspections.assign'), () => D().users.filter((u) => u.role === 'inspector' && u.active).map((u) => ({ id: u.id, name: u.name })));
  route('POST', '/api/staff/inspections', perm('inspections.assign'), ({ user, body }) => {
    const a = staffApp(body.applicationId);
    expect(a, 'review');
    const office = user.role === 'reviewer' ? user.office : REVIEWERS.includes(body.office) ? body.office : fail(400, 'Choose the office the visit is for.');
    if (!a.reviews.some((r) => r.office === office && r.status === 'pending')) fail(409, 'That office has no open review on this application.');
    if (D().inspections.some((i) => i.applicationId === a.id && i.office === office && i.status === 'scheduled')) fail(409, 'A visit for that office is already scheduled.');
    const inspector = D().users.find((u) => u.id === body.inspectorId && u.role === 'inspector' && u.active) || fail(400, 'Choose an inspector.');
    const date = /^\d{4}-\d{2}-\d{2}$/.test(body.date) && body.date >= today() ? body.date : fail(400, 'Choose today or a later date.');
    for (const old of D().inspections) if (old.applicationId === a.id && old.office === office && old.status === 'done' && old.result.recommendation !== 'pass') old.status = 'superseded';
    const i = { id: newId(), applicationId: a.id, office, inspectorId: inspector.id, date, status: 'scheduled', result: null, by: user.name, at: now() };
    D().inspections.push(i);
    history(a, user, 'Inspection scheduled', `${date}, ${OFFICES[office].short}`);
    log(user, 'Inspection scheduled', a.ref, `${office} ${date} ${inspector.name}`);
    notify(a, 'Inspection scheduled', `An inspector will visit ${a.form.businessName} on ${date}.`);
    return showInspection(i);
  });
  route('POST', '/api/staff/inspections/:id/result', perm('inspections.record'), ({ user, params, body }) => {
    const i = D().inspections.find((x) => x.id === params.id && x.inspectorId === user.id) || fail(404, 'No such inspection.');
    if (i.status !== 'scheduled') fail(409, 'This inspection is already recorded.');
    const a = findApp(i.applicationId);
    const recommendation = ['pass', 'reinspect', 'fail'].includes(body.recommendation) ? body.recommendation : fail(400, 'Choose a recommendation.');
    const findings = text(body.findings, 1000);
    if (recommendation !== 'pass') need(findings, 'What was found');
    const deadline = recommendation === 'reinspect' ? (/^\d{4}-\d{2}-\d{2}$/.test(body.deadline) && body.deadline >= today() ? body.deadline : fail(400, 'Set a date by which it must be corrected.')) : null;
    const within = (v, m) => (v != null && v !== '' && Number.isFinite(Number(v)) && Math.abs(Number(v)) <= m ? Number(Number(v).toFixed(6)) : null);
    const lat = within(body.lat, 90);
    const lng = within(body.lng, 180);
    let photo = null;
    if (body.photo?.data) { const f = storeFile(user, body.photo, a.id, true); f.inspection = true; photo = f.id; }
    i.result = { checklist: CHECKLIST.map((label, n) => ({ label, ok: Boolean(body.checklist?.[n]) })), findings, recommendation, deadline, photo, lat: lng == null ? null : lat, lng: lat == null ? null : lng, at: now() };
    i.status = 'done';
    history(a, user, 'Inspection recorded', { pass: 'Passed', reinspect: `Correct by ${deadline}`, fail: 'Failed' }[recommendation]);
    log(user, 'Inspection recorded', a.ref, recommendation);
    if (recommendation === 'reinspect') notify(a, 'Correct what the inspector found', `${a.ref}: ${findings} Correct this by ${deadline}.`);
    return showInspection(i);
  });

  // ----- Permits, collections, dashboard, reports -----
  route('GET', '/api/staff/permits', perm('permits.view'), ({ query }) => { const q = text(query.get('q'), 80).toLowerCase(); return D().permits.filter((p) => !q || `${p.no} ${p.name} ${p.barangay}`.toLowerCase().includes(q)).map((p) => ({ ...p, status: permitStatus(p) })).reverse().slice(0, 300); });
  route('POST', '/api/staff/permits/:id/status', perm('permits.status'), ({ user, params, body }) => {
    const p = D().permits.find((x) => x.id === params.id && x.kind === 'permit') || fail(404, 'No such permit.');
    const to = ['active', 'suspended', 'revoked'].includes(body.status) ? body.status : fail(400, 'Choose a status.');
    if (!['active', 'suspended'].includes(p.status) || p.status === to) fail(409, `This permit is ${permitStatus(p)}, so it cannot be changed that way.`);
    const reason = need(text(body.reason, 300), 'A reason');
    Object.assign(p, { status: to, statusNote: reason });
    log(user, `Permit ${to === 'active' ? 'reinstated' : to}`, p.no, reason);
    return { ...p, status: permitStatus(p) };
  });
  const paidApps = () => D().applications.filter((a) => a.payment);
  const localDay = (iso) => ymd(new Date(iso));
  route('GET', '/api/staff/collections', perm('collections'), ({ query }) => {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(query.get('day')) ? query.get('day') : today();
    const items = paidApps().filter((a) => localDay(a.payment.at) === day).map((a) => ({ id: a.id, ref: a.ref, name: a.form.businessName, ...a.payment }));
    const channels = {};
    for (const i of items) { const c = channels[i.channel] ||= { count: 0, total: 0 }; c.count += 1; c.total = round2(c.total + i.amount); }
    return { day, items, channels, total: round2(items.reduce((s, i) => s + i.amount, 0)) };
  });
  route('GET', '/api/staff/dashboard', perm('dashboard'), () => {
    const year = today().slice(0, 4);
    const apps = D().applications.filter((a) => a.status !== 'draft');
    const count = (list, key) => list.reduce((m, x) => { const k = key(x); m[k] = (m[k] || 0) + 1; return m; }, {});
    const done = apps.filter((a) => ['released', 'disapproved'].includes(a.status) && a.clock.runs.length);
    const months = [];
    for (let n = 11; n >= 0; n -= 1) { const d = clock(); d.setDate(1); d.setMonth(d.getMonth() - n); const m = ymd(d).slice(0, 7); months.push({ month: m, received: apps.filter((a) => localDay(a.submittedAt).startsWith(m)).length, released: D().permits.filter((p) => p.issuedAt.startsWith(m)).length, revenue: round2(paidApps().filter((a) => localDay(a.payment.at).startsWith(m)).reduce((s, a) => s + a.payment.amount, 0)) }); }
    const open = apps.filter((a) => OPEN.includes(a.status));
    const active = D().businesses.filter((b) => b.status === 'active');
    return {
      year, status: count(apps, (a) => a.status), open: open.length, late: open.filter((a) => clockOf(a)?.level === 'late').length, due: open.filter((a) => clockOf(a)?.level === 'due').length,
      onTime: done.length ? Math.round((done.filter((a) => clockOf(a).level !== 'late').length / done.length) * 100) : null, decided: done.length,
      averageDays: done.length ? round2(done.reduce((s, a) => s + clockOf(a).used, 0) / done.length) : null,
      revenue: round2(paidApps().filter((a) => localDay(a.payment.at).startsWith(year)).reduce((s, a) => s + a.payment.amount, 0)),
      businesses: active.length, months, barangays: Object.entries(count(active, (b) => b.barangay)).sort((a, b) => b[1] - a[1]).slice(0, 8),
      lines: Object.entries(count(active, (b) => lineOf(b.lines[0]?.code)?.name || 'Other')).sort((a, b) => b[1] - a[1]).slice(0, 8),
      offices: REVIEWERS.map((o) => ({ office: o, waiting: open.filter((a) => a.reviews.some((r) => r.office === o && r.status === 'pending')).length })),
    };
  });
  const REPORTS = {
    businesses: () => [['Business no.', 'Name', 'Trade name', 'Owner', 'Ownership', 'Lines of business', 'Barangay', 'Address', 'Workers', 'Registered', 'Status'], ...D().businesses.map((b) => [b.no, b.name, b.tradeName, b.ownerName, OWNERSHIP[b.ownership]?.label, lineNames(b.lines), b.barangay, b.address, b.employees, b.since, b.status])],
    collections: () => [['Date', 'Application', 'Business', 'Channel', 'Receipt', 'Municipal funds', 'For the barangay', 'For the BFP', 'Total'], ...paidApps().map((a) => { const fund = (f) => round2([...a.assessment.items, ...a.assessment.adjustments].filter((i) => (i.fund || 'municipal') === f).reduce((s, i) => s + i.amount, 0)); return [localDay(a.payment.at), a.ref, a.form.businessName, a.payment.channel, a.payment.receiptNo, fund('municipal'), fund('barangay'), fund('bfp'), a.payment.amount]; })],
    processing: () => [['Application', 'Type', 'Business', 'Submitted', 'Class', 'Days allowed', 'Working days used', 'Within the limit', 'Status'], ...D().applications.filter((a) => a.status !== 'draft').map((a) => { const c = clockOf(a); return [a.ref, TYPES[a.type].short, a.form.businessName, localDay(a.submittedAt), COMPLEXITY[a.complexity]?.label, c?.limit ?? '', c?.used ?? '', c ? (c.level === 'late' ? 'No' : 'Yes') : '', STATUSES[a.status].label]; })],
    permits: () => [['Number', 'Kind', 'Business', 'Barangay', 'Issued', 'Valid until', 'Status'], ...D().permits.map((p) => [p.no, p.kind, p.name, p.barangay, p.issuedAt, p.validUntil || '', permitStatus(p)])],
  };
  route('GET', '/api/staff/reports/:kind', perm('reports'), ({ user, params }) => {
    const make = Object.hasOwn(REPORTS, params.kind) ? REPORTS[params.kind] : fail(404, 'No such report.');
    log(user, 'Report exported', params.kind);
    return { raw: { bytes: Buffer.from(csv(make())), type: 'text/csv; charset=utf-8', headers: { 'Content-Disposition': `attachment; filename="${params.kind}-${today()}.csv"` } } };
  });

  // ----- Administration -----
  route('GET', '/api/staff/settings', perm('settings'), () => { feesNow(); return S(); });
  route('PUT', '/api/staff/settings/fees', perm('settings'), ({ user, body }) => {
    const next = structuredClone(S().nextFees || feesNow());
    const share = (v, label, max) => (v !== '' && Number(v) >= 0 && Number(v) <= max ? Number(v) : fail(400, `${label} must be from 0 to ${max * 100}%, the most the law allows.`));
    for (const f of next.regulatory) if (body.regulatory?.[f.id] != null) f.amount = amount(body.regulatory[f.id], f.label, 1e6);
    if (body.surcharge != null) next.penalty.surcharge = share(body.surcharge, 'Surcharge', 0.25);
    if (body.interest != null) next.penalty.interest = share(body.interest, 'Interest', 0.02);
    if (body.effectivity) next.effectivity = /^\d{4}-\d{2}-\d{2}$/.test(body.effectivity) ? body.effectivity : fail(400, 'Enter the effectivity date.');
    if (next.effectivity > today()) S().nextFees = next;
    else { S().fees = next; S().nextFees = null; }
    log(user, 'Fees changed', 'Settings', `Effective ${next.effectivity}`);
    return S();
  });
  route('PUT', '/api/staff/settings/requirements', perm('settings'), ({ user, body }) => {
    const r = S().requirements.find((x) => x.id === body.id) || fail(404, 'No such requirement.');
    r.label = need(text(body.label, 160), 'The name');
    r.required = Boolean(body.required);
    log(user, 'Requirement changed', r.id, `${r.label} (${r.required ? 'required' : 'optional'})`);
    return S();
  });
  route('PUT', '/api/staff/settings/routing', perm('settings'), ({ user, body }) => {
    if (!Object.hasOwn(S().routing, body.key)) fail(404, 'No such transaction.');
    S().routing[body.key] = REVIEWERS.filter((o) => Array.isArray(body.offices) && body.offices.includes(o));
    log(user, 'Routing changed', body.key, S().routing[body.key].join(', ') || 'no offices');
    return S();
  });
  route('GET', '/api/staff/users', perm('users'), () => D().users.map((u) => ({ ...publicUser(u), active: u.active })));
  route('PUT', '/api/staff/users/:id', perm('users'), ({ user, params, body }) => {
    const u = D().users.find((x) => x.id === params.id) || fail(404, 'No such account.');
    if (u.id === user.id) fail(400, 'You cannot turn off your own account.');
    u.active = Boolean(body.active);
    if (!u.active) sessions.destroyForUser(u.id);
    log(user, u.active ? 'Account turned on' : 'Account turned off', u.username);
    return { ...publicUser(u), active: u.active };
  });
  route('GET', '/api/staff/audit', perm('audit'), ({ query }) => { const q = text(query.get('q'), 80).toLowerCase(); return { chain: audit.verify(), items: D().audit.filter((e) => !q || `${e.actor} ${e.action} ${e.record} ${e.detail}`.toLowerCase().includes(q)).slice(-300).reverse() }; });
  route('GET', '/api/staff/audit.csv', perm('audit'), ({ user }) => { log(user, 'Report exported', 'audit'); return { raw: { bytes: Buffer.from(csv([['No.', 'When', 'Who', 'Role', 'Action', 'Record', 'Detail'], ...D().audit.map((e) => [e.seq, e.at, e.actor, ROLES[e.role]?.label || '', e.action, e.record, e.detail])])), type: 'text/csv; charset=utf-8', headers: { 'Content-Disposition': 'attachment; filename="audit-trail.csv"' } } }; });
  route('GET', '/api/staff/outbox', perm('audit'), () => D().outbox.slice(-200).reverse());
  route('POST', '/api/staff/demo/reset', perm('settings'), async ({ body }) => {
    if (body.confirm !== 'RESET') fail(400, 'Type RESET to confirm.');
    // Made aside and then swapped in, so nobody sees half of it.
    const fresh = memoryDb();
    await seedDemo(fresh, clock);
    db.clearFiles();
    for (const f of fresh.data.files) db.putFile(f.id, fresh.getFile(f.id));
    db.data = fresh.data;
    sessions.clear();
    return { ok: true };
  });

  // ----- Dispatcher -----
  const match = (method, pathname) => {
    const parts = pathname.split('/').slice(1);
    for (const r of routes) {
      if (r.method !== method || r.parts.length !== parts.length) continue;
      const params = {};
      if (r.parts.every((p, i) => (p.startsWith(':') ? ((params[p.slice(1)] = parts[i]), parts[i] !== '') : p === parts[i]))) return { r, params };
    }
    return null;
  };
  const userOf = (req) => {
    const token = parseCookies(req.headers?.cookie)[COOKIE];
    const s = token && sessions.get(token);
    const user = s && D().users.find((u) => u.id === s.userId && u.active);
    return { token, user: user ? { ...user, office: user.office || ROLES[user.role].office || '' } : null };
  };
  async function api(req, url, body = {}) {
    limits.hit('all', clientIp(req));
    let path;
    try { path = decodeURIComponent(url.pathname); } catch { throw new HttpError(400, 'Bad address.'); }
    const found = match(req.method, path) || fail(404, 'Not found.');
    const { user, token } = userOf(req);
    if (found.r.allow) {
      if (!user) fail(401, 'Please sign in.');
      if (!found.r.allow(user)) fail(403, 'Your account cannot do this.');
    }
    return perform(found, { user, token, req, body: body && typeof body === 'object' ? body : {}, query: url.searchParams }, path);
  }
  async function perform(found, ctx, path) {
    const data = await found.r.fn({ ...ctx, params: found.params });
    if (found.r.method !== 'GET' || path.includes('/reports/') || path.endsWith('.csv')) db.save();
    return data?.raw || { data };
  }
  // The same steps without a browser, for the demo data and the tests. Permissions still apply.
  api.as = async (username, method, path, body = {}) => {
    const u = D().users.find((x) => x.username === username);
    const [pathname, search = ''] = path.split('?');
    const found = match(method, pathname) || fail(404, 'Not found.');
    const user = u && { ...u, office: u.office || ROLES[u.role].office || '' };
    if (found.r.allow && !(user && found.r.allow(user))) fail(user ? 403 : 401, 'Your account cannot do this.');
    const out = await perform(found, { user, body, req: { headers: {}, socket: {} }, query: new URLSearchParams(search) }, pathname);
    return out.data ?? out.bytes;
  };
  api.signedIn = (req) => Boolean(userOf(req).user);
  api.audit = audit;
  return api;
}

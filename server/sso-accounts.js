// Single sign-on (0.83): what every provider shares about CORE's own side. Which CORE account a
// sign-in may reach (only by the Sign-in email an administrator set), the email domains, the site's
// address, "Fill sign-in emails from HR work emails", and whether an account may open anything.
// Moved here from server/sso.js (Sign in with Microsoft) when Sign in with Keycloak arrived.
import { HttpError } from './util.js';
import { confinedTo } from '../shared/roles.js';
import { moduleOn } from '../shared/modules.js';

export const DOMAIN_RE = /^(?=.{3,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
// Printable ASCII only (security review, 0.83): Unicode case folding maps some characters onto ASCII
// letters (KELVIN SIGN U+212A lowercases to "k"), so a look-alike address could equal another one
// after toLowerCase(). Addresses are checked as written, then folded with asciiLower (A-Z only).
export const EMAIL_RE = /^[\x21-\x3f\x41-\x7e]{1,64}@([a-z0-9-]+\.)+[a-z]{2,63}$/i;
export const asciiLower = (s) => String(s).replace(/[A-Z]/g, (c) => c.toLowerCase());
// Email services anyone can sign up to: never a company's own domain.
const PUBLIC_MAIL = new Set(['gmail.com', 'googlemail.com', 'yahoo.com', 'ymail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'icloud.com', 'me.com', 'aol.com', 'proton.me', 'protonmail.com', 'gmx.com', 'mail.com', 'zoho.com', 'yandex.com', 'onmicrosoft.com']);

// The account's Sign-in email (Users & Access → Edit), lower case, or null. Only administrators set it
// (users.manage is theirs alone); a provider's sign-in is matched only against it, never against an
// employee record's work email (HR edits those).
export const signInEmailOf = (user) => (typeof user?.email === 'string' && user.email && EMAIL_RE.test(user.email) ? asciiLower(user.email) : null);

const bad = (msg) => new HttpError(400, msg);
export function cleanDomains(input) {
  const list = Array.isArray(input) ? input : String(input ?? '').split(/[\s,;]+/);
  const out = [];
  for (const raw of list) {
    const d = String(raw ?? '').trim().toLowerCase().replace(/^@/, '');
    if (!d) continue;
    if (!DOMAIN_RE.test(d)) throw bad(`"${d.slice(0, 60)}" is not an email domain. Write the part after the @, e.g. lancastertechdev.com.`);
    if (PUBLIC_MAIL.has(d) || d.endsWith('.onmicrosoft.com')) throw bad(`${d} is not your company's own domain. Use the domain of your work email addresses, e.g. lancastertechdev.com.`);
    if (!out.includes(d)) out.push(d);
  }
  if (out.length > 10) throw bad('List at most 10 email domains.');
  return out;
}
export const cleanStoredDomains = (v) => (Array.isArray(v) ? v.filter((d) => typeof d === 'string' && DOMAIN_RE.test(d)).slice(0, 10) : []);

// The address the provider sends people back to: the site's main address (in the AWS set-up, the first
// of ALLOWED_HOSTS, over HTTPS: deploy/aws/site-address), or the address CORE was opened at.
export function siteOrigin(origin) {
  const main = (process.env.ALLOWED_HOSTS || '').split(',').map((h) => h.trim()).filter(Boolean)[0];
  if (main && process.env.COOKIE_SECURE === '1') return `https://${main}`;
  return String(origin || 'http://localhost').replace(/\/+$/, '');
}

// SSO_TEST_AUTHORITY (server.js): a fake identity provider on this computer, for the browser checks
// only. Used only when NODE_ENV is "test", never with COOKIE_SECURE=1 (a real, HTTPS site), and only for
// an http://127.0.0.1 or http://localhost address; otherwise null.
export function testAuthorityFrom(env = process.env) {
  const v = String(env.SSO_TEST_AUTHORITY || '');
  if (!v || env.NODE_ENV !== 'test' || env.COOKIE_SECURE === '1') return null;
  return /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(v) ? v : null;
}

// Fill sign-in emails from HR work emails: which accounts would get their employee record's work email
// as their Sign-in email, and which are left as they are, and why. Nothing changes until an
// administrator confirms rows (applySignInEmails applies only rows that are still exactly as proposed).
// s.domains: the allowed email domains; anyDomain: no domain list means every domain (Keycloak, whose
// domain list is optional); linkedOf(user): whether the account is linked to the provider already.
export function planSignInEmails(db, s, { anyDomain = false, linkedOf = (u) => Boolean(u.microsoft?.oid) } = {}) {
  const domains = s.domains || [];
  const everyDomain = anyDomain && !domains.length;
  const users = db.data.users;
  const empById = new Map((db.data.employees || []).map((e) => [e.id, e]));
  const taken = new Map();
  for (const u of users) if (signInEmailOf(u)) taken.set(signInEmailOf(u), u);
  const candidates = [];
  const skipped = [];
  for (const u of users) {
    const emp = u.employeeId ? empById.get(u.employeeId) : null;
    if (!emp) continue;
    const rawWork = typeof emp.email === 'string' ? emp.email.trim() : '';
    const work = rawWork && EMAIL_RE.test(rawWork) ? asciiLower(rawWork) : '';
    const row = { id: u.id, username: u.username, name: u.name, role: u.role, active: u.active !== false, current: signInEmailOf(u), proposed: work || null, linked: linkedOf(u) };
    const skip = (reason) => skipped.push({ ...row, reason });
    if (u.role === 'admin') skip('Administrator account: type its sign-in email yourself (Users & Access → Edit).');
    else if (!work) skip('Its employee record has no work email.');
    else if (row.current === work) skip('Already set to this email.');
    else if (row.current) skip('Already has another sign-in email. Change it in Users & Access if it is wrong.');
    else if (work.length > 254 || !EMAIL_RE.test(work)) skip('The work email is not a valid address.');
    else if (!everyDomain && !domains.includes(work.split('@')[1])) skip(domains.length ? `Not in an allowed email domain (${domains.join(', ')}).` : 'No allowed email domains are set yet.');
    else if (taken.has(work)) skip(`Already the sign-in email of the account "${taken.get(work).username}".`);
    else candidates.push(row);
  }
  // Two accounts whose employee records have the same work email: neither (an administrator decides).
  const count = new Map();
  for (const r of candidates) count.set(r.proposed, (count.get(r.proposed) || 0) + 1);
  const rows = [];
  for (const r of candidates) {
    if (count.get(r.proposed) > 1) skipped.push({ ...r, reason: 'Another account\'s employee record has the same work email.' });
    else rows.push(r);
  }
  const byName = (a, b) => a.name.localeCompare(b.name);
  return { rows: rows.sort(byName), skipped: skipped.sort(byName) };
}

// Applies the rows an administrator ticked ({ id, email } pairs), only those still exactly as proposed
// now (HR may have changed a work email since): one audit entry per account. linkedNote: said in the
// audit entry of an account already linked ("The account stays linked to its … account").
export function applySignInEmails({ db, audit, plan, picked, by, linkedNote }) {
  if (!Array.isArray(picked) || !picked.length) throw new HttpError(400, 'Tick the accounts whose sign-in email to fill in.');
  if (picked.length > 5000) throw new HttpError(400, 'Too many accounts at once.');
  const rows = new Map(plan.rows.map((r) => [r.id, r]));
  const applied = [];
  const notApplied = [];
  const seen = new Set();
  for (const p of picked) {
    const id = typeof p?.id === 'string' ? p.id : '';
    const rawEmail = typeof p?.email === 'string' ? p.email.trim() : '';
    const email = rawEmail && EMAIL_RE.test(rawEmail) ? asciiLower(rawEmail) : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const row = rows.get(id);
    const target = db.data.users.find((u) => u.id === id);
    if (!row || !target || row.proposed !== email) {
      notApplied.push({ id, username: target?.username || null, reason: 'Changed since the preview: open it again.' });
      continue;
    }
    target.email = row.proposed;
    target.updatedAt = new Date().toISOString();
    applied.push(row);
  }
  if (applied.length) db.save();
  for (const r of applied) {
    audit.record('user.sign-in-email', {
      entity: 'user', entityId: r.id, label: `${r.name} (${r.username})`, changes: [{ field: 'email', from: '(empty)', to: r.proposed }],
      note: `Sign-in email filled in from the HR work email on the employee record, confirmed by ${by.name}${r.linked ? `. ${linkedNote}` : ''}`,
    });
  }
  return { applied: applied.length, notApplied };
}

// Whether the account may open anything at all (Event staff open CUSTOM APP only, if it is on).
export function opensSomething(db, user) {
  const only = confinedTo(user);
  return !only || only.some((m) => moduleOn(db.data.modules, m));
}

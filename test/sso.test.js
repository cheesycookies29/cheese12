// Sign in with Microsoft (0.83): settings, the OpenID Connect flow and its checks, how a Microsoft
// account is matched to a CORE account and linked, Required mode, and unlinking. Against a fake
// Microsoft on this computer (test/support/fake-microsoft.js): nothing here reaches Microsoft.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { openDb } from '../server/db.js';
import { createApi } from '../server/api.js';
import { hashPassword } from '../server/auth.js';
import { Redirect } from '../server/util.js';
import { codeAt, stepAt, base32Encode } from '../server/totp.js';
import { createSecrets } from '../server/secrets.js';
import { cleanDomains, createFlows, siteOrigin } from '../server/sso.js';
import { SSO_ERRORS, PASSWORD_OFF_MESSAGE, ssoErrorMessage } from '../shared/sso.js';
import { startFakeMicrosoft } from './support/fake-microsoft.js';

const PW = 'Correct-Horse-42';
const DOMAIN = 'lancastertechdev.com';
const fake = await startFakeMicrosoft({
  accounts: {
    ana: { oid: randomUUID(), upn: `ana.reyes@${DOMAIN}`, email: `ana.reyes@${DOMAIN}`, name: 'Ana Reyes' },
    juan: { oid: randomUUID(), upn: `juan.cruz@${DOMAIN}`, email: `juan.cruz@${DOMAIN}`, name: 'Juan Dela Cruz' },
    boss: { oid: randomUUID(), upn: `boss@${DOMAIN}`, name: 'Ada Admin' },
    nobody: { oid: randomUUID(), upn: `nobody@${DOMAIN}`, name: 'Not in CORE' },
    outsider: { oid: randomUUID(), upn: 'someone@gmail.com', email: 'someone@gmail.com', name: 'Outsider' },
    guest: { oid: randomUUID(), upn: `ana.reyes_${DOMAIN}#EXT#@lancaster.onmicrosoft.com`, email: `guest.person@${DOMAIN}`, name: 'Guest', extra: { idp: 'https://sts.windows.net/9188040d-6c67-4c5b-b112-36a304b66dad/' } },
    staff: { oid: randomUUID(), upn: `event.staff@${DOMAIN}`, name: 'Event Staff' },
  },
});
after(() => fake.close());

const audit = (db) => fs.readFileSync(path.join(db.dir, 'audit-log.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const newDb = () => openDb(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ltdc-sso-')), 'db.json'));

// A browser: a cookie jar (several cookies, Max-Age=0 removes one), one network address.
function browser(handle, { ip = '10.0.0.5' } = {}) {
  const jar = new Map();
  const call = async (method, url, body = {}) => {
    try {
      const res = await handle({ method, headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), 'user-agent': 'Mozilla/5.0 Chrome/130.0' }, socket: { remoteAddress: ip } }, new URL(url, 'http://localhost'), body);
      for (const c of [].concat(res.headers['Set-Cookie'] || [])) {
        const [k, v] = c.split(';')[0].split('=');
        if (/Max-Age=0\b/.test(c)) jar.delete(k);
        else jar.set(k, v);
      }
      return res.data;
    } catch (err) {
      return { status: err.status, error: err.message, code: err.code };
    }
  };
  call.jar = jar;
  return call;
}

// Sign in with Microsoft as `account`: Start, Microsoft's page (the fake), the callback.
async function ssoSignIn(b, account, { tamper = null, error = null, before = null } = {}) {
  const start = await b('GET', '/api/auth/microsoft/start');
  assert.ok(start instanceof Redirect, `start redirects (${JSON.stringify(start)})`);
  if (start.location.startsWith('/?')) return { start, code: new URL(start.location, 'http://x').searchParams.get('sso_error') };
  const callback = fake.authorize(start.location, account, { error });
  if (tamper) fake.tamper = tamper;
  before?.();
  const back = await b('GET', callback.replace(/^https?:\/\/[^/]+/, ''));
  assert.ok(back instanceof Redirect, `callback redirects (${JSON.stringify(back)})`);
  return { start, callback, back, code: back.location === '/' ? null : new URL(back.location, 'http://x').searchParams.get('sso_error') };
}

const SETTINGS = () => ({ mode: 'on', tenantId: fake.tenant, clientId: fake.clientId, clientSecret: fake.secret, domains: DOMAIN });

// A company: an administrator (with 2-step verification), Ana (her account's sign-in email), Juan (his
// employee record's work email), event staff, and an administrator whose employee record has an email.
async function company({ rateLimits = false } = {}) {
  const db = newDb();
  const handle = createApi(db, { rateLimits, sso: { authority: fake.base, allowHttp: true, refetchMs: 0 } });
  const admin = browser(handle);
  await admin('POST', '/api/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const emp = (first, last, email) => {
    const e = { id: randomUUID(), employeeNo: `E-${first}`, firstName: first, lastName: last, email, hireDate: '2024-01-01', status: 'Active', payType: 'monthly', rate: 30000 };
    db.data.employees.push(e);
    return e;
  };
  const juanRec = emp('Juan', 'Dela Cruz', `juan.cruz@${DOMAIN}`);
  const bossRec = emp('Boss', 'Person', `boss@${DOMAIN}`);
  const mk = async (body) => {
    const u = await admin('POST', '/api/users', { password: PW, mustChangePassword: false, ...body });
    assert.ok(u.id, JSON.stringify(u));
    return u;
  };
  const ana = await mk({ name: 'Ana Reyes', username: 'ana', role: 'hr', email: `Ana.Reyes@${DOMAIN}` });
  const juan = await mk({ name: 'Juan Dela Cruz', username: 'juan', role: 'employee', employeeId: juanRec.id });
  const boss = await mk({ name: 'Boss Person', username: 'boss', role: 'admin', employeeId: bossRec.id });
  const staff = await mk({ name: 'Event Staff', username: 'staff', role: 'eventstaff', email: `event.staff@${DOMAIN}` });
  return { db, handle, admin, ids: { ana: ana.id, juan: juan.id, boss: boss.id, staff: staff.id }, user: (id) => db.data.users.find((u) => u.id === id) };
}

test('off by default: no button, start and callback go back to the sign-in page, settings are Off', async () => {
  const { handle, admin } = await company();
  const anon = browser(handle);
  const status = await anon('GET', '/api/auth/status');
  assert.deepEqual(status.microsoftSignIn, { enabled: false, mode: 'off' });
  const start = await anon('GET', '/api/auth/microsoft/start');
  assert.ok(start instanceof Redirect);
  assert.equal(start.location, '/?sso_error=off');
  const cb = await anon('GET', '/api/auth/microsoft/callback?code=x&state=y');
  assert.equal(cb.location, '/?sso_error=off');
  const s = await admin('GET', '/api/security-settings/microsoft');
  assert.equal(s.mode, 'off');
  assert.equal(s.ready, false);
  assert.deepEqual(s.secret, { set: false });
  assert.equal(s.redirectUri, 'http://localhost/api/auth/microsoft/callback');
  assert.equal(fake.calls.length, 0, 'nothing called Microsoft');
});

test('settings: administrators only, validated with plain messages, the secret sealed and never sent back', async () => {
  const { db, handle, admin } = await company();
  const ana = browser(handle);
  await ana('POST', '/api/auth/login', { username: 'ana', password: PW });
  assert.equal((await ana('GET', '/api/security-settings/microsoft')).status, 403);
  assert.equal((await ana('PUT', '/api/security-settings/microsoft', SETTINGS())).status, 403);

  const put = (body) => admin('PUT', '/api/security-settings/microsoft', body);
  assert.match((await put({ ...SETTINGS(), tenantId: 'common' })).error, /not “common”, “organizations”/);
  assert.match((await put({ ...SETTINGS(), tenantId: 'organizations' })).error, /only your own company/);
  assert.match((await put({ ...SETTINGS(), tenantId: 'lancastertechdev.com' })).error, /Directory \(tenant\) ID is a code/);
  assert.match((await put({ ...SETTINGS(), clientId: '1234' })).error, /Application \(client\) ID is a code/);
  assert.match((await put({ ...SETTINGS(), domains: 'gmail.com' })).error, /not your company's own domain/);
  assert.match((await put({ ...SETTINGS(), domains: 'not a domain!' })).error, /is not an email domain/);
  assert.match((await put({ ...SETTINGS(), clientSecret: randomUUID() })).error, /Secret ID/);
  assert.match((await put({ ...SETTINGS(), clientSecret: 'short' })).error, /does not look like a client secret/);
  assert.match((await put({ mode: 'on' })).error, /fill in the Directory \(tenant\) ID, the Application \(client\) ID, the client secret and at least one email domain/);
  assert.match((await put({ mode: 'maybe' })).error, /Choose Off/);
  assert.equal(db.data.settings.microsoft, undefined, 'nothing saved by a refused change');

  const saved = await put({ ...SETTINGS(), domains: `@${DOMAIN.toUpperCase()}, ${DOMAIN}` });
  assert.equal(saved.mode, 'on');
  assert.deepEqual(saved.domains, [DOMAIN]);
  assert.deepEqual(saved.secret, { set: true, hint: fake.secret.slice(-4), setAt: saved.secret.setAt, readable: true });
  assert.ok(!JSON.stringify(saved).includes(fake.secret), 'the secret is not sent back');
  assert.ok(!JSON.stringify(await admin('GET', '/api/security-settings/microsoft')).includes(fake.secret));
  // Changing something else keeps the secret; an empty secret is "keep the one there is".
  const again = await put({ mode: 'required', clientSecret: '' });
  assert.equal(again.mode, 'required');
  assert.equal(again.secret.hint, fake.secret.slice(-4));
  db.save();
  assert.ok(!fs.readFileSync(db.file, 'utf8').includes(fake.secret), 'sealed in the data file');
  assert.match(db.data.settings.microsoft.clientSecret, /^v1:/);
  assert.equal(createSecrets(db.dir).open(db.data.settings.microsoft.clientSecret), fake.secret);
  // Audited, without the secret.
  const entries = audit(db).filter((e) => e.action === 'settings.microsoft');
  assert.equal(entries.length, 2);
  assert.deepEqual(entries[0].changes.find((c) => c.field === 'clientSecret'), { field: 'clientSecret', from: 'not set', to: 'replaced' });
  assert.ok(!fs.readFileSync(path.join(db.dir, 'audit-log.jsonl'), 'utf8').includes(fake.secret), 'never in the audit log');
  // The Settings center lists it, without the secret, and does not export it.
  const center = await admin('GET', '/api/admin/config');
  assert.ok(JSON.stringify(center).includes(fake.tenant));
  assert.ok(!JSON.stringify(center).includes(fake.secret) && !JSON.stringify(center).includes('clientSecret'));
  assert.ok(!JSON.stringify(await admin('GET', '/api/admin/config/export')).includes(fake.secret));
  // The public status: whether it is on and the mode, nothing else.
  const status = await browser(handle)('GET', '/api/auth/status');
  assert.deepEqual(status.microsoftSignIn, { enabled: true, mode: 'required' });
  assert.ok(!JSON.stringify(status).includes(fake.tenant) && !JSON.stringify(status).includes(fake.clientId));
  assert.deepEqual(cleanDomains('a.example.com;B.example.org a.example.com'), ['a.example.com', 'b.example.org']);
});

test('Test the connection: directory, keys, app and secret, in plain words', async () => {
  const { admin } = await company();
  const ok = await admin('POST', '/api/security-settings/microsoft/test', { tenantId: fake.tenant, clientId: fake.clientId, clientSecret: fake.secret });
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.deepEqual(ok.checks.map((c) => c.name), ['directory', 'keys', 'app']);
  const wrongSecret = await admin('POST', '/api/security-settings/microsoft/test', { tenantId: fake.tenant, clientId: fake.clientId, clientSecret: 'definitely-not-the-secret' });
  assert.equal(wrongSecret.ok, false);
  assert.match(wrongSecret.checks.at(-1).message, /client secret is wrong \(AADSTS7000215\)/);
  const wrongApp = await admin('POST', '/api/security-settings/microsoft/test', { tenantId: fake.tenant, clientId: randomUUID(), clientSecret: fake.secret });
  assert.match(wrongApp.checks.at(-1).message, /not registered in this directory/);
  const wrongTenant = await admin('POST', '/api/security-settings/microsoft/test', { tenantId: randomUUID(), clientId: fake.clientId, clientSecret: fake.secret });
  assert.equal(wrongTenant.checks[0].ok, false);
  assert.match(wrongTenant.checks[0].message, /Directory \(tenant\) ID/);
  const common = await admin('POST', '/api/security-settings/microsoft/test', { tenantId: 'common' });
  assert.match(common.checks[0].message, /not “common”/);
});

test('the happy path: Microsoft → a CORE session like a password sign-in, without the 2-step code; the link is made', async () => {
  const { db, handle, admin, ids, user } = await company();
  await admin('PUT', '/api/security-settings/microsoft', SETTINGS());
  // Ana has CORE 2-step verification: Microsoft's own sign-in checks count instead.
  user(ids.ana).twoFactor = { secret: 'x', enabledAt: new Date().toISOString(), lastStep: -1, recovery: [] };
  const b = browser(handle);
  // Signed in before as someone else in this browser: that session ends (a fresh one is made).
  await b('POST', '/api/auth/login', { username: 'juan', password: PW });
  const oldCookie = b.jar.get('ltdc_sid');
  const { start, back, code } = await ssoSignIn(b, 'ana');
  assert.equal(code, null);
  assert.equal(back.location, '/');
  // The request to Microsoft: code flow with PKCE (S256), state, nonce, the redirect URI, select_account.
  const q = new URL(start.location).searchParams;
  assert.equal(new URL(start.location).pathname, `/${fake.tenant}/oauth2/v2.0/authorize`);
  assert.equal(q.get('response_type'), 'code');
  assert.equal(q.get('response_mode'), 'query');
  assert.equal(q.get('scope'), 'openid email profile');
  assert.equal(q.get('code_challenge_method'), 'S256');
  assert.equal(q.get('prompt'), 'select_account');
  assert.equal(q.get('redirect_uri'), 'http://localhost/api/auth/microsoft/callback');
  assert.ok(q.get('state').length >= 32 && q.get('nonce').length >= 32 && q.get('code_challenge').length === 43);
  assert.ok(!b.jar.has('ltdc_sso'), 'the sign-in cookie is cleared');
  assert.notEqual(b.jar.get('ltdc_sid'), oldCookie);
  const me = await b('GET', '/api/auth/status');
  assert.equal(me.user.username, 'ana');
  assert.equal(me.user.microsoftLinked.email, `ana.reyes@${DOMAIN}`);
  assert.equal(me.user.microsoft, undefined, 'the ids stay on the server');
  const stale = browser(handle);
  stale.jar.set('ltdc_sid', oldCookie);
  assert.equal((await stale('GET', '/api/auth/status')).user, null, 'the old session of this browser ended');
  assert.ok(user(ids.ana).lastLoginAt);
  assert.equal(user(ids.ana).microsoft.oid, fake.accounts.ana.oid);
  assert.equal(user(ids.ana).microsoft.tid, fake.tenant);
  const log = audit(db);
  assert.ok(log.some((e) => e.action === 'auth.sso-linked' && e.entityId === ids.ana));
  assert.ok(log.some((e) => e.action === 'auth.login' && e.entityId === ids.ana && e.note === 'Signed in with Microsoft'));
  // Juan is matched by his employee record's work email.
  const j = browser(handle);
  assert.equal((await ssoSignIn(j, 'juan')).code, null);
  assert.equal((await j('GET', '/api/auth/status')).user.username, 'juan');
});

test('state: missing cookie, another browser\'s cookie, a replayed or unknown state are refused', async () => {
  const { db, handle, admin } = await company();
  await admin('PUT', '/api/security-settings/microsoft', SETTINGS());
  const b = browser(handle);
  assert.equal((await ssoSignIn(b, 'ana', { before: () => b.jar.delete('ltdc_sso') })).code, 'expired');
  // Started in browser A, finished in browser B (which started its own): B's cookie does not match.
  const a = browser(handle);
  const other = browser(handle);
  const startA = await a('GET', '/api/auth/microsoft/start');
  await other('GET', '/api/auth/microsoft/start');
  const cb = fake.authorize(startA.location, 'ana').replace(/^https?:\/\/[^/]+/, '');
  assert.equal(new URL((await other('GET', cb)).location, 'http://x').searchParams.get('sso_error'), 'expired');
  assert.equal((await a('GET', cb)).location, '/?sso_error=expired', 'the state is gone after one try, whatever happened');
  // A callback that worked, replayed.
  const c = browser(handle);
  const ok = await ssoSignIn(c, 'ana');
  assert.equal(ok.code, null);
  const replay = browser(handle);
  replay.jar.set('ltdc_sso', 'anything');
  assert.equal((await replay('GET', ok.callback.replace(/^https?:\/\/[^/]+/, ''))).location, '/?sso_error=expired');
  assert.equal((await browser(handle)('GET', '/api/auth/microsoft/callback?code=abc&state=made-up')).location, '/?sso_error=expired');
  assert.equal(SSO_ERRORS.expired, ssoErrorMessage('expired'));
  assert.ok(audit(db).filter((e) => e.action === 'auth.sso-failed').some((e) => /cookie does not match/.test(e.note)));
  assert.ok(audit(db).filter((e) => e.action === 'auth.sso-failed').some((e) => /did not send the sign-in cookie/.test(e.note)));
  // Cancelled at Microsoft.
  assert.equal((await ssoSignIn(browser(handle), 'ana', { error: 'access_denied' })).code, 'cancelled');
  // An expired flow (10 minutes).
  let t = 0;
  const flows = createFlows({ now: () => t });
  const f = flows.start();
  t = 10 * 60000 + 1;
  assert.throws(() => flows.take(f.state, f.binding), (e) => e.code === 'expired' && /10 minutes/.test(e.reason));
});

test('the ID token: wrong iss, aud, tid or nonce, expired, not yet valid, bad signature, unknown key, other algorithms', async () => {
  const { db, handle, admin } = await company();
  await admin('PUT', '/api/security-settings/microsoft', SETTINGS());
  const now = Math.floor(Date.now() / 1000);
  const cases = [
    ['iss', (c) => ({ claims: { ...c, iss: `https://login.microsoftonline.com/${fake.tenant}/v2.0` } }), /\(iss\)/],
    ['aud', (c) => ({ claims: { ...c, aud: randomUUID() } }), /\(aud\)/],
    ['tid', (c) => ({ claims: { ...c, tid: randomUUID() } }), /\(tid\)/],
    ['nonce', (c) => ({ claims: { ...c, nonce: 'someone-elses-nonce' } }), /nonce/],
    ['no nonce', (c) => ({ claims: { ...c, nonce: undefined } }), /nonce/],
    ['expired', (c) => ({ claims: { ...c, exp: now - 600, iat: now - 900, nbf: now - 900 } }), /expired \(exp\)/],
    ['not yet', (c) => ({ claims: { ...c, nbf: now + 600 } }), /not valid yet/],
    ['old iat', (c) => ({ claims: { ...c, iat: now - 3600 } }), /\(iat\)/],
    ['bad signature', (c, h) => ({ header: { ...h, kid: fake.kid }, key: { ...fake.strangerKey, kid: fake.kid } }), /signature is not valid/],
    ['unknown key', () => ({ key: fake.strangerKey }), /key Microsoft does not publish/],
    ['HS256', (c, h) => ({ header: { ...h, alg: 'HS256' } }), /not signed with RS256/],
    ['none', (c, h) => ({ header: { ...h, alg: 'none' } }), /not signed with RS256/],
    ['no oid', (c) => ({ claims: { ...c, oid: undefined } }), /\(oid\)/],
  ];
  for (const [name, tamper, why] of cases) {
    const b = browser(handle);
    const r = await ssoSignIn(b, 'ana', { tamper });
    assert.equal(r.code, 'failed', name);
    assert.equal((await b('GET', '/api/auth/status')).user, null, `${name}: not signed in`);
    assert.match(audit(db).filter((e) => e.action === 'auth.sso-failed').at(-1).note, why, name);
  }
  assert.equal(db.data.users.find((u) => u.username === 'ana').microsoft, undefined, 'no link from a refused token');
  // Microsoft rotates its signing key: the new key id is fetched once, and sign-in goes on working.
  assert.equal((await ssoSignIn(browser(handle), 'ana')).code, null);
  fake.rotate();
  const keyCalls = () => fake.calls.filter(([, p]) => p.endsWith('/discovery/v2.0/keys')).length;
  const before = keyCalls();
  assert.equal((await ssoSignIn(browser(handle), 'ana')).code, null, 'the rotated key is fetched');
  assert.equal(keyCalls(), before + 1);
  assert.equal((await ssoSignIn(browser(handle), 'ana')).code, null);
  assert.equal(keyCalls(), before + 1, 'then cached');
  // No token secret or code in the audit log.
  const raw = fs.readFileSync(path.join(db.dir, 'audit-log.jsonl'), 'utf8');
  assert.ok(!/eyJ[A-Za-z0-9_-]{20,}\./.test(raw), 'no token in the audit log');
});

test('matching: unknown, other domain, guest, disabled, ambiguous, administrators only by their own email, event staff', async () => {
  const { db, handle, admin, ids, user } = await company();
  await admin('PUT', '/api/security-settings/microsoft', SETTINGS());
  const tryAs = async (account) => {
    const b = browser(handle);
    const r = await ssoSignIn(b, account);
    return { code: r.code, user: (await b('GET', '/api/auth/status')).user };
  };
  assert.equal((await tryAs('nobody')).code, 'not-linked');
  assert.equal(ssoErrorMessage('not-linked'), "Your Microsoft account isn't linked to a CORE account. Ask your administrator.");
  assert.equal((await tryAs('outsider')).code, 'domain');
  assert.equal((await tryAs('guest')).code, 'domain');
  // The administrator account whose employee record has boss@: not matched by that email (HR edits it).
  assert.equal((await tryAs('boss')).code, 'not-linked');
  await admin('PUT', `/api/users/${ids.boss}`, { name: 'Boss Person', username: 'boss', role: 'admin', employeeId: user(ids.boss).employeeId, active: true, email: `boss@${DOMAIN}` });
  assert.equal((await tryAs('boss')).user?.username, 'boss', 'by the account\'s own sign-in email, which only administrators set');
  // Disabled.
  await admin('PUT', `/api/users/${ids.juan}`, { name: 'Juan Dela Cruz', username: 'juan', role: 'employee', employeeId: user(ids.juan).employeeId, active: false });
  const disabled = await tryAs('juan');
  assert.equal(disabled.code, 'disabled');
  assert.equal(disabled.user, null);
  // Two accounts with the same email (an employee record edited to another account's sign-in email).
  db.data.employees.find((e) => e.id === user(ids.juan).employeeId).email = `ana.reyes@${DOMAIN}`;
  user(ids.juan).active = true;
  assert.equal((await tryAs('ana')).code, 'ambiguous');
  db.data.employees.find((e) => e.id === user(ids.juan).employeeId).email = `juan.cruz@${DOMAIN}`;
  // Event staff open CUSTOM APP only: refused while it is off, signed in once it is on.
  assert.equal((await tryAs('staff')).code, 'no-modules');
  await admin('PUT', '/api/admin/modules', { modules: { customapp: true } });
  assert.equal((await tryAs('staff')).user?.username, 'staff');
  const reasons = audit(db).filter((e) => e.action === 'auth.sso-failed').map((e) => e.note);
  assert.ok(reasons.some((r) => /No CORE account has the email nobody@/.test(r)));
  assert.ok(reasons.some((r) => /not in an allowed domain/.test(r)));
  assert.ok(reasons.some((r) => /guest account/.test(r)));
  assert.ok(reasons.some((r) => /juan is disabled/.test(r)));
  assert.ok(reasons.some((r) => /2 CORE accounts have the email/.test(r)));
  // The account's sign-in email is unique, and checked.
  assert.match((await admin('PUT', `/api/users/${ids.staff}`, { name: 'Event Staff', username: 'staff', role: 'eventstaff', active: true, email: `juan.cruz@${DOMAIN}` })).error, /already used by the account "juan"/);
  assert.match((await admin('PUT', `/api/users/${ids.staff}`, { name: 'Event Staff', username: 'staff', role: 'eventstaff', active: true, email: 'not-an-email' })).error, /full address/);
});

test('the link: made on the first match, used afterwards; an email change still works; a recycled email takes over nothing', async () => {
  const { db, handle, admin, ids, user } = await company();
  await admin('PUT', '/api/security-settings/microsoft', SETTINGS());
  assert.equal((await ssoSignIn(browser(handle), 'ana')).code, null);
  const linkedAt = user(ids.ana).microsoft.linkedAt;
  // Ana's address changes at Microsoft (married name): the link (object id) still finds her account.
  const was = { ...fake.accounts.ana };
  fake.accounts.ana = { ...was, upn: `ana.santos@${DOMAIN}`, email: `ana.santos@${DOMAIN}` };
  const b = browser(handle);
  assert.equal((await ssoSignIn(b, 'ana')).code, null);
  assert.equal((await b('GET', '/api/auth/status')).user.username, 'ana');
  assert.equal(user(ids.ana).microsoft.linkedAt, linkedAt, 'the same link');
  assert.equal(user(ids.ana).microsoft.email, `ana.santos@${DOMAIN}`, 'the email shown is kept current');
  // Her old address goes to a new person (a new Microsoft account): Ana's account stays hers.
  fake.accounts.newcomer = { oid: randomUUID(), upn: `ana.reyes@${DOMAIN}`, email: `ana.reyes@${DOMAIN}`, name: 'New Ana' };
  const n = browser(handle);
  assert.equal((await ssoSignIn(n, 'newcomer')).code, 'linked-elsewhere');
  assert.equal((await n('GET', '/api/auth/status')).user, null);
  assert.equal(user(ids.ana).microsoft.oid, was.oid);
  assert.ok(audit(db).some((e) => e.action === 'auth.sso-failed' && /linked to another Microsoft account/.test(e.note)));
  fake.accounts.ana = was;
  delete fake.accounts.newcomer;
});

test('Required: passwords refused for everyone but administrators, who keep password + 2-step', async () => {
  const { db, handle, admin, ids, user } = await company();
  // The administrator turns on 2-step verification for themselves.
  const setup = await admin('POST', '/api/me/2fa/setup', { password: PW });
  await admin('POST', '/api/me/2fa/enable', { code: codeAt(setup.secret, stepAt()) });
  await admin('POST', '/api/auth/login', { username: 'admin', password: PW }).catch(() => {});
  await admin('PUT', '/api/security-settings/microsoft', { ...SETTINGS(), mode: 'required' });
  const ana = browser(handle);
  const refused = await ana('POST', '/api/auth/login', { username: 'ana', password: PW });
  assert.equal(refused.status, 403);
  assert.equal(refused.error, PASSWORD_OFF_MESSAGE);
  assert.equal((await ana('GET', '/api/auth/status')).user, null);
  // A wrong password says only that: nobody learns which usernames are administrators'.
  assert.equal((await ana('POST', '/api/auth/login', { username: 'ana', password: 'Wrong-Password-1' })).error, 'Incorrect username or password.');
  assert.ok(audit(db).some((e) => e.action === 'auth.login-failed' && /Password sign-in is off/.test(e.note)));
  // The administrator: password, then the 2-step code, as before.
  const adm = browser(handle);
  const step1 = await adm('POST', '/api/auth/login', { username: 'admin', password: PW });
  assert.equal(step1.twoFactorRequired, true);
  const secret = createSecrets(db.dir).open(db.data.users.find((u) => u.username === 'admin').twoFactor.secret);
  await adm('POST', '/api/auth/2fa', { challenge: step1.challenge, code: codeAt(secret, stepAt() + 1) });
  assert.equal((await adm('GET', '/api/auth/status')).user.username, 'admin');
  // Microsoft for the others; a temporary password or the 2-step policy no longer stands in the way.
  user(ids.ana).mustChangePassword = true;
  await adm('PUT', '/api/security-settings', { twoFactor: 'all' });
  const viaMs = browser(handle);
  assert.equal((await ssoSignIn(viaMs, 'ana')).code, null);
  const me = (await viaMs('GET', '/api/auth/status')).user;
  assert.equal(me.mustChangePassword, false);
  assert.equal(me.twoFactorSetupRequired, false);
  assert.ok(Array.isArray(await viaMs('GET', '/api/me/sessions')), 'Ana can use CORE');
  // Alongside passwords: the temporary password must be replaced again, as for a password sign-in.
  await adm('PUT', '/api/security-settings/microsoft', { mode: 'on' });
  assert.equal((await viaMs('GET', '/api/auth/status')).user.mustChangePassword, true);
  assert.equal((await ana('POST', '/api/auth/login', { username: 'juan', password: PW })).user?.username, 'juan', 'passwords work again');
  assert.equal(base32Encode(Buffer.from('x')).length > 0, true);
});

test('Users & Access: the link shows, an administrator unlinks it (audited, signed out), accounts without an email are listed', async () => {
  const { db, handle, admin, ids, user } = await company();
  await admin('PUT', '/api/security-settings/microsoft', SETTINGS());
  const ana = browser(handle);
  await ssoSignIn(ana, 'ana');
  let list = await admin('GET', '/api/users');
  const row = (id) => list.find((u) => u.id === id);
  assert.deepEqual(row(ids.ana).microsoftLinked, { at: user(ids.ana).microsoft.linkedAt, email: `ana.reyes@${DOMAIN}` });
  assert.ok(!JSON.stringify(list).includes(fake.accounts.ana.oid), 'the object id stays on the server');
  assert.deepEqual(row(ids.ana).microsoftEmails, [`ana.reyes@${DOMAIN}`]);
  assert.deepEqual(row(ids.juan).microsoftEmails, [`juan.cruz@${DOMAIN}`]);
  assert.deepEqual(list.find((u) => u.username === 'admin').microsoftEmails, [], 'no email: cannot use Microsoft sign-in');
  assert.equal((await admin('GET', '/api/security-settings/microsoft')).accounts.noEmail, 2, 'admin and boss (an administrator\'s work email does not count)');
  assert.equal((await admin('GET', '/api/security-settings/microsoft')).accounts.linked, 1);
  const juan = browser(handle);
  await juan('POST', '/api/auth/login', { username: 'juan', password: PW });
  assert.equal((await juan('POST', `/api/users/${ids.ana}/microsoft/unlink`)).status, 403);
  assert.deepEqual(await admin('POST', `/api/users/${ids.ana}/microsoft/unlink`), { ok: true });
  assert.equal(user(ids.ana).microsoft, undefined);
  assert.equal((await ana('GET', '/api/auth/status')).user, null, 'signed out');
  assert.ok(audit(db).some((e) => e.action === 'user.microsoft-unlink' && e.entityId === ids.ana && /ana.reyes@/.test(e.note)));
  assert.match((await admin('POST', `/api/users/${ids.ana}/microsoft/unlink`)).error, /not linked/);
  list = await admin('GET', '/api/users');
  assert.equal(row(ids.ana).microsoftLinked, undefined);
  // The next Microsoft sign-in links again by email.
  assert.equal((await ssoSignIn(browser(handle), 'ana')).code, null);
  assert.ok(user(ids.ana).microsoft);
});

test('rate limits: the Microsoft routes count as sign-in attempts per network address', async () => {
  const { handle, admin } = await company({ rateLimits: true });
  await admin('PUT', '/api/security-settings/microsoft', SETTINGS());
  const b = browser(handle, { ip: '10.9.9.9' });
  const answers = [];
  for (let i = 0; i < 22; i++) answers.push((await b('GET', '/api/auth/microsoft/start')).location);
  assert.ok(answers.slice(0, 20).every((l) => l.startsWith(fake.base)));
  assert.equal(answers.at(-1), '/?sso_error=busy');
  assert.equal(ssoErrorMessage('busy'), SSO_ERRORS.busy);
  assert.equal(ssoErrorMessage('<script>'), SSO_ERRORS.failed, 'an unknown code shows the general message');
});

test('the redirect URI is the site\'s main address in the AWS set-up, and the address CORE was opened at elsewhere', () => {
  const saved = { a: process.env.ALLOWED_HOSTS, c: process.env.COOKIE_SECURE };
  try {
    process.env.ALLOWED_HOSTS = 'ltdc-core.com,www.ltdc-core.com';
    process.env.COOKIE_SECURE = '1';
    assert.equal(siteOrigin('https://www.ltdc-core.com'), 'https://ltdc-core.com');
    delete process.env.COOKIE_SECURE;
    assert.equal(siteOrigin('http://localhost:3000/'), 'http://localhost:3000');
  } finally {
    for (const [k, v] of [['ALLOWED_HOSTS', saved.a], ['COOKIE_SECURE', saved.c]]) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

test('a backup keeps the sign-in email and the Microsoft link; a bad link refuses the restore', async () => {
  const { handle, admin, ids } = await company();
  await admin('PUT', '/api/security-settings/microsoft', SETTINGS());
  await ssoSignIn(browser(handle), 'ana');
  const backup = await admin('GET', '/api/admin/export');
  const fresh = await company();
  const restored = await fresh.admin('POST', '/api/admin/import', { ...backup, password: PW });
  assert.ok(!restored.error, restored.error);
  const ana = fresh.db.data.users.find((u) => u.id === ids.ana);
  assert.equal(ana.email, `ana.reyes@${DOMAIN}`);
  assert.equal(ana.microsoft.oid, fake.accounts.ana.oid);
  const broken = structuredClone(backup);
  broken.users.find((u) => u.id === ids.ana).microsoft = { oid: 'not-a-guid', tid: fake.tenant };
  assert.match((await admin('POST', '/api/admin/import', { ...broken, password: PW })).error, /invalid link to a Microsoft account/);
  void hashPassword;
});

test('the sign-in page: Microsoft\'s button (logo, words, light and dark), the "or" line, the folded password form', () => {
  const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const login = read('public/js/views/login.js');
  const css = read('public/css/styles.css');
  for (const colour of ['#f25022', '#7fba00', '#00a4ef', '#ffb900']) assert.ok(login.includes(colour), `the four-square logo (${colour})`);
  assert.match(login, /<span>Sign in with Microsoft<\/span>/);
  assert.match(login, /Administrator\? Sign in with a password/);
  assert.match(login, /aria-expanded="false" aria-controls="pw-fold"/);
  assert.match(login, /ssoErrorMessage\(code\)/, 'the reason comes from a fixed list, never from the address');
  assert.match(css, /\.ms-signin \{[^}]*background: #fff;[^}]*color: #5e5e5e;/);
  assert.match(css, /:root\[data-theme='dark'\] \.ms-signin \{ background: #2f2f2f;[^}]*color: #fff;/);
  assert.ok(!/<script/i.test(login) && !/on(click|load)=/.test(login), 'nothing inline: the page policy allows no inline script');
});

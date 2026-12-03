// Sign in with Microsoft (0.83): settings, the OpenID Connect flow and its checks, how a Microsoft
// account is matched to a CORE account (only by its admin-set Sign-in email) and linked, the fill from HR
// work emails, what the browser and a backup get, and unlinking. Against a fake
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
import { cleanDomains, createFlows, siteOrigin, cleanSso, testAuthorityFrom, guestReason } from '../server/sso.js';
import { keepServerSettings } from '../server/api.js';
import { publicUser } from '../server/auth.js';
import { SSO_ERRORS, SSO_MODES, ssoErrorMessage } from '../shared/sso.js';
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

// A company: an administrator, Ana (HR; her account's sign-in email), Juan (an employee; only his
// employee record's work email, no sign-in email), event staff (a sign-in email), and an administrator
// whose employee record has a work email.
async function company({ rateLimits = false } = {}) {
  const db = newDb();
  const handle = createApi(db, { rateLimits, sso: { offered: true, authority: fake.base, allowHttp: true, refetchMs: 0 } });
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
  return { db, handle, admin, emp, ids: { ana: ana.id, juan: juan.id, boss: boss.id, staff: staff.id }, recs: { juan: juanRec.id, boss: bossRec.id }, user: (id) => db.data.users.find((u) => u.id === id), mk };
}

test('off by default: no button, start and callback go back to the sign-in page, settings are Off', async () => {
  const { handle, admin } = await company();
  const anon = browser(handle);
  const status = await anon('GET', '/api/auth/status');
  assert.deepEqual(status.microsoftSignIn, { enabled: false });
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
  // There is no "required" mode any more: Microsoft sign-in is always optional.
  assert.match((await put({ mode: 'required' })).error, /Choose Off, or On/);
  assert.deepEqual(Object.keys(SSO_MODES), ['off', 'on']);
  // Changing something else keeps the secret; an empty secret is "keep the one there is".
  const again = await put({ domains: `${DOMAIN}, example.org`, clientSecret: '' });
  assert.equal(again.mode, 'on');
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
  // The Settings center: Microsoft sign-in is parked in this release, so it is not listed at all; never
  // its secret, and it is not exported.
  const center = await admin('GET', '/api/admin/config');
  assert.ok(!JSON.stringify(center).includes(fake.tenant), 'not listed while parked');
  assert.ok(!center.areas.some((a) => a.id === 'microsoft'));
  assert.ok(!JSON.stringify(center).includes(fake.secret) && !JSON.stringify(center).includes('clientSecret'));
  assert.ok(!JSON.stringify(await admin('GET', '/api/admin/config/export')).includes(fake.secret));
  // The public status: whether it is on, nothing else.
  const status = await browser(handle)('GET', '/api/auth/status');
  assert.deepEqual(status.microsoftSignIn, { enabled: true });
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
  assert.equal(q.get('scope'), 'openid profile', 'no email scope: CORE does not use the email claim');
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
  // Juan has only a work email on his employee record (HR's): not matched until an administrator sets
  // his account's Sign-in email.
  const j = browser(handle);
  assert.equal((await ssoSignIn(j, 'juan')).code, 'refused');
  assert.equal((await j('GET', '/api/auth/status')).user, null);
  assert.equal(user(ids.juan).microsoft, undefined);
  assert.ok(audit(db).some((e) => e.action === 'auth.sso-failed' && /No CORE account has the sign-in email juan.cruz@/.test(e.note)));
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

test('matching: only the admin-set Sign-in email; every refusal is one generic message, the reason in the audit log', async () => {
  const { db, handle, admin, ids, user } = await company();
  await admin('PUT', '/api/security-settings/microsoft', SETTINGS());
  const tryAs = async (account, opts) => {
    const b = browser(handle);
    const r = await ssoSignIn(b, account, opts);
    return { code: r.code, location: r.back?.location, user: (await b('GET', '/api/auth/status')).user };
  };
  const lastReason = () => audit(db).filter((e) => e.action === 'auth.sso-failed').at(-1).note;
  const refused = async (account, why, opts) => {
    const r = await tryAs(account, opts);
    assert.equal(r.code, 'refused', `${account}: ${why}`);
    assert.equal(r.location, '/?sso_error=refused', 'the browser gets only the generic code');
    assert.equal(r.user, null);
    assert.match(lastReason(), why);
  };
  await refused('nobody', /No CORE account has the sign-in email nobody@/);
  await refused('outsider', /not in an allowed domain/);
  await refused('guest', /guest account of the directory \(#EXT#/);
  // The administrator account whose employee record has boss@: not matched by that email (HR edits it).
  await refused('boss', /No CORE account has the sign-in email boss@/);
  await admin('PUT', `/api/users/${ids.boss}`, { name: 'Boss Person', username: 'boss', role: 'admin', employeeId: user(ids.boss).employeeId, active: true, email: `boss@${DOMAIN}` });
  assert.equal((await tryAs('boss')).user?.username, 'boss', 'by the account\'s own sign-in email, which only administrators set');
  // Disabled.
  await admin('PUT', `/api/users/${ids.ana}`, { name: 'Ana Reyes', username: 'ana', role: 'hr', active: false });
  await refused('ana', /ana is disabled/);
  await admin('PUT', `/api/users/${ids.ana}`, { name: 'Ana Reyes', username: 'ana', role: 'hr', active: true });
  // Two accounts with the same sign-in email (only by editing the data file; the screens refuse it).
  user(ids.staff).email = `ana.reyes@${DOMAIN}`;
  await refused('ana', /2 CORE accounts have the sign-in email ana.reyes@/);
  user(ids.staff).email = `event.staff@${DOMAIN}`;
  // Event staff open CUSTOM APP only: refused while it is off, signed in once it is on.
  await refused('staff', /opens no module that is on/);
  await admin('PUT', '/api/admin/modules', { modules: { customapp: true } });
  assert.equal((await tryAs('staff')).user?.username, 'staff');
  // The sentences: one for every refusal about the account; the others say nothing about accounts.
  assert.equal(ssoErrorMessage('refused'), "CORE couldn't sign you in with Microsoft. Ask your administrator.");
  assert.deepEqual(Object.keys(SSO_ERRORS).sort(), ['busy', 'cancelled', 'expired', 'failed', 'off', 'refused']);
  for (const old of ['not-linked', 'domain', 'ambiguous', 'disabled', 'linked-elsewhere', 'no-modules']) assert.equal(ssoErrorMessage(old), SSO_ERRORS.failed);
  // The account's sign-in email is unique, and checked.
  assert.match((await admin('PUT', `/api/users/${ids.staff}`, { name: 'Event Staff', username: 'staff', role: 'eventstaff', active: true, email: `ANA.REYES@${DOMAIN}` })).error, /already used by the account "ana"/);
  assert.match((await admin('PUT', `/api/users/${ids.staff}`, { name: 'Event Staff', username: 'staff', role: 'eventstaff', active: true, email: 'not-an-email' })).error, /full address/);
  // Someone's HR work email is no longer "taken": only sign-in emails are compared.
  const ok = await admin('PUT', `/api/users/${ids.staff}`, { name: 'Event Staff', username: 'staff', role: 'eventstaff', active: true, email: `juan.cruz@${DOMAIN}` });
  assert.equal(ok.email, `juan.cruz@${DOMAIN}`);
});

test('the claims: the email claim alone never matches; #EXT#, acct=1 and another idp are refused; the UPN must be one', async () => {
  const { db, handle, admin, ids, user } = await company();
  await admin('PUT', '/api/security-settings/microsoft', SETTINGS());
  const lastReason = () => audit(db).filter((e) => e.action === 'auth.sso-failed').at(-1).note;
  const attempt = async (tamper, why, name) => {
    const b = browser(handle);
    const r = await ssoSignIn(b, 'ana', { tamper: (c) => ({ claims: tamper(c) }) });
    assert.equal(r.code, 'refused', name);
    assert.equal((await b('GET', '/api/auth/status')).user, null, name);
    assert.match(lastReason(), why, name);
  };
  const other = randomUUID();
  // Another Microsoft account whose `email` claim is Ana's sign-in email (people and apps can set it).
  await attempt((c) => ({ ...c, oid: other, preferred_username: `mallory@${DOMAIN}`, email: `ana.reyes@${DOMAIN}` }), /No CORE account has the sign-in email mallory@/, 'email claim, another UPN');
  await attempt((c) => ({ ...c, oid: other, preferred_username: 'mallory@contoso.com', email: `ana.reyes@${DOMAIN}` }), /mallory@contoso.com is not in an allowed domain/, 'email claim, a UPN in another domain');
  await attempt((c) => ({ ...c, oid: other, preferred_username: undefined, upn: undefined, email: `ana.reyes@${DOMAIN}` }), /no sign-in name/, 'email claim and no UPN');
  // Guests, whatever optional claims there are.
  await attempt((c) => ({ ...c, oid: other, preferred_username: `ana.reyes_${DOMAIN}#EXT#@lancaster.onmicrosoft.com`, upn: undefined, idp: undefined, acct: undefined }), /#EXT#/, '#EXT# alone');
  await attempt((c) => ({ ...c, oid: other, preferred_username: `ana.reyes@${DOMAIN}`, upn: `ana.reyes_${DOMAIN}#ext#@lancaster.onmicrosoft.com` }), /#EXT#/, '#EXT# in upn');
  await attempt((c) => ({ ...c, oid: other, acct: 1 }), /guest account of the directory \(acct 1\)/, 'acct 1');
  await attempt((c) => ({ ...c, oid: other, idp: 'https://sts.windows.net/9188040d-6c67-4c5b-b112-36a304b66dad/' }), /another identity provider \(idp/, 'idp of another provider');
  await attempt((c) => ({ ...c, oid: other, idp: 'live.com' }), /another identity provider/, 'idp live.com');
  // A guest is refused even when an account is already linked to its object id.
  assert.equal((await ssoSignIn(browser(handle), 'ana')).code, null);
  await attempt((c) => ({ ...c, acct: 1 }), /acct 1/, 'a linked account turned guest');
  // The two sign-in name claims must agree.
  await attempt((c) => ({ ...c, oid: other, preferred_username: `ana.reyes@${DOMAIN}`, upn: `mallory@${DOMAIN}` }), /sign-in names differ/, 'upn and preferred_username differ');
  assert.equal(user(ids.ana).microsoft.oid, fake.accounts.ana.oid, 'still linked to Ana only');
  // A member of this directory: acct 0, idp absent or this directory's own.
  assert.equal(guestReason({ acct: 0, preferred_username: 'a@x.com', tid: fake.tenant, iss: 'i' }), null);
  assert.equal(guestReason({ idp: `https://sts.windows.net/${fake.tenant}/`, tid: fake.tenant, iss: 'i' }), null);
  assert.equal(guestReason({ idp: 'i', tid: fake.tenant, iss: 'i' }), null);
  // The UPN matches case-insensitively.
  user(ids.ana).email = `ana.reyes@${DOMAIN}`;
  delete user(ids.ana).microsoft;
  const b = browser(handle);
  assert.equal((await ssoSignIn(b, 'ana', { tamper: (c) => ({ claims: { ...c, preferred_username: `Ana.Reyes@${DOMAIN.toUpperCase()}` } }) })).code, null);
  assert.equal((await b('GET', '/api/auth/status')).user.username, 'ana');
});

test('HR changing a work email cannot cause a link', async () => {
  const { db, handle, admin, ids, recs, user } = await company();
  await admin('PUT', '/api/security-settings/microsoft', SETTINGS());
  // HR (Ana) gives Juan's employee record the work email of a Microsoft account she controls.
  const hr = browser(handle);
  await hr('POST', '/api/auth/login', { username: 'ana', password: PW });
  const rec = db.data.employees.find((e) => e.id === recs.juan);
  const changed = await hr('PUT', `/api/employees/${recs.juan}`, { ...rec, email: `nobody@${DOMAIN}` });
  if (changed.error) rec.email = `nobody@${DOMAIN}`; // the employee form's own rules aside: the record has it
  assert.equal(db.data.employees.find((e) => e.id === recs.juan).email, `nobody@${DOMAIN}`);
  const b = browser(handle);
  assert.equal((await ssoSignIn(b, 'nobody')).code, 'refused');
  assert.equal((await b('GET', '/api/auth/status')).user, null);
  assert.equal(user(ids.juan).microsoft, undefined);
  // And the administrator's: HR edits the boss's record; the administrator account is not reached.
  db.data.employees.find((e) => e.id === recs.boss).email = `nobody@${DOMAIN}`;
  assert.equal((await ssoSignIn(browser(handle), 'nobody')).code, 'refused');
  assert.equal(user(ids.boss).microsoft, undefined);
  // HR cannot set an account's sign-in email (users.manage is administrators' only).
  assert.equal((await hr('PUT', `/api/users/${ids.juan}`, { name: 'Juan', username: 'juan', role: 'employee', employeeId: recs.juan, active: true, email: `nobody@${DOMAIN}` })).status, 403);
  assert.equal((await hr('GET', '/api/security-settings/microsoft/sign-in-emails')).status, 403);
  assert.equal((await hr('POST', '/api/security-settings/microsoft/sign-in-emails', { accounts: [{ id: ids.juan, email: `nobody@${DOMAIN}` }] })).status, 403);
  assert.equal(user(ids.juan).email ?? null, null);
});

test('Fill sign-in emails from HR work emails: a preview with reasons; only confirmed rows, still as shown, are applied (audited)', async () => {
  const { db, handle, admin, emp, mk, ids, recs, user } = await company();
  await admin('PUT', '/api/security-settings/microsoft', SETTINGS());
  // More people: one in another domain, two records with the same work email, one whose work email is
  // Ana's sign-in email, one already set, one without a work email.
  const rec = (n, email) => emp(n, 'Test', email).id;
  const maria = await mk({ name: 'Maria', username: 'maria', role: 'employee', employeeId: rec('Maria', 'maria@gmail.com') });
  const dup1 = await mk({ name: 'Dup One', username: 'dup1', role: 'employee', employeeId: rec('Dup1', `same@${DOMAIN}`) });
  const dup2 = await mk({ name: 'Dup Two', username: 'dup2', role: 'employee', employeeId: rec('Dup2', `same@${DOMAIN}`) });
  const clash = await mk({ name: 'Clash', username: 'clash', role: 'employee', employeeId: rec('Clash', `ana.reyes@${DOMAIN}`) });
  const done = await mk({ name: 'Done', username: 'done', role: 'employee', employeeId: rec('Done', `done@${DOMAIN}`), email: `done@${DOMAIN}` });
  const other = await mk({ name: 'Other', username: 'other', role: 'employee', employeeId: rec('Other', `other.work@${DOMAIN}`), email: `other@${DOMAIN}` });
  const blank = await mk({ name: 'Blank', username: 'blank', role: 'employee', employeeId: rec('Blank', '') });
  const plan = await admin('GET', '/api/security-settings/microsoft/sign-in-emails');
  assert.deepEqual(plan.rows.map((r) => [r.username, r.current, r.proposed]), [['juan', null, `juan.cruz@${DOMAIN}`]]);
  const why = Object.fromEntries(plan.skipped.map((r) => [r.username, r.reason]));
  assert.match(why.boss, /Administrator account/);
  assert.match(why.maria, /Not in an allowed email domain/);
  assert.match(why.dup1, /same work email/);
  assert.match(why.dup2, /same work email/);
  assert.match(why.clash, /Already the sign-in email of the account "ana"/);
  assert.match(why.done, /Already set/);
  assert.match(why.other, /Already has another sign-in email/);
  assert.match(why.blank, /no work email/);
  assert.equal((await admin('GET', '/api/security-settings/microsoft')).accounts.fillable, 1);
  // Nothing changed by looking.
  assert.equal(user(ids.juan).email ?? null, null);
  assert.equal(audit(db).filter((e) => e.action === 'user.sign-in-email').length, 0);
  // Nothing ticked: refused. Rows not in the preview (an administrator, a skipped account, a made-up
  // address): not applied.
  assert.match((await admin('POST', '/api/security-settings/microsoft/sign-in-emails', { accounts: [] })).error, /Tick the accounts/);
  const forged = await admin('POST', '/api/security-settings/microsoft/sign-in-emails', { accounts: [{ id: ids.boss, email: `boss@${DOMAIN}` }, { id: maria.id, email: 'maria@gmail.com' }, { id: dup1.id, email: `same@${DOMAIN}` }, { id: ids.juan, email: `mallory@${DOMAIN}` }] });
  assert.equal(forged.applied, 0);
  assert.equal(forged.notApplied.length, 4);
  for (const u of [ids.boss, maria.id, dup1.id, ids.juan]) assert.equal(user(u).email ?? null, null);
  // HR changes Juan's work email after the preview: the row as shown is not applied.
  db.data.employees.find((e) => e.id === recs.juan).email = `juan.new@${DOMAIN}`;
  const stale = await admin('POST', '/api/security-settings/microsoft/sign-in-emails', { accounts: [{ id: ids.juan, email: `juan.cruz@${DOMAIN}` }] });
  assert.equal(stale.applied, 0);
  assert.match(stale.notApplied[0].reason, /Changed since the preview/);
  db.data.employees.find((e) => e.id === recs.juan).email = `juan.cruz@${DOMAIN}`;
  // Confirmed: Juan only. One audit entry for him.
  const applied = await admin('POST', '/api/security-settings/microsoft/sign-in-emails', { accounts: [{ id: ids.juan, email: `JUAN.CRUZ@${DOMAIN}` }] });
  assert.equal(applied.applied, 1);
  assert.deepEqual(applied.rows, []);
  assert.equal(user(ids.juan).email, `juan.cruz@${DOMAIN}`);
  for (const u of [blank.id, dup2.id, clash.id]) assert.equal(user(u).email ?? null, null);
  const entries = audit(db).filter((e) => e.action === 'user.sign-in-email');
  assert.equal(entries.length, 1);
  assert.equal(entries[0].entityId, ids.juan);
  assert.match(entries[0].note, /HR work email.*confirmed by Ada Admin/);
  assert.deepEqual(entries[0].changes, [{ field: 'email', from: '(empty)', to: `juan.cruz@${DOMAIN}` }]);
  // Juan can now sign in with Microsoft.
  const j = browser(handle);
  assert.equal((await ssoSignIn(j, 'juan')).code, null);
  assert.equal((await j('GET', '/api/auth/status')).user.username, 'juan');
  void done;
});

test('a new sign-in email on a linked account: the link stays, the change is audited and said', async () => {
  const { db, handle, admin, ids, user } = await company();
  await admin('PUT', '/api/security-settings/microsoft', SETTINGS());
  assert.equal((await ssoSignIn(browser(handle), 'ana')).code, null);
  const saved = await admin('PUT', `/api/users/${ids.ana}`, { name: 'Ana Reyes', username: 'ana', role: 'hr', active: true, email: `ana.santos@${DOMAIN}` });
  assert.match(saved.notice, /stays linked to the Microsoft account ana.reyes@/);
  assert.equal(user(ids.ana).microsoft.oid, fake.accounts.ana.oid, 'nothing cleared');
  const entry = audit(db).filter((e) => e.action === 'user.update' && e.entityId === ids.ana).at(-1);
  assert.deepEqual(entry.changes.find((c) => c.field === 'email'), { field: 'email', from: `ana.reyes@${DOMAIN}`, to: `ana.santos@${DOMAIN}` });
  assert.match(entry.note, /stays linked/);
  const row = (await admin('GET', '/api/users')).find((u) => u.id === ids.ana);
  assert.equal(row.email, `ana.santos@${DOMAIN}`);
  assert.equal(row.microsoftLinked.email, `ana.reyes@${DOMAIN}`);
  // She still signs in by the link.
  const b = browser(handle);
  assert.equal((await ssoSignIn(b, 'ana')).code, null);
  assert.equal((await b('GET', '/api/auth/status')).user.username, 'ana');
  // A change on an account that is not linked says nothing more.
  assert.equal((await admin('PUT', `/api/users/${ids.staff}`, { name: 'Event Staff', username: 'staff', role: 'eventstaff', active: true, email: `staff2@${DOMAIN}` })).notice, undefined);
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
  assert.equal((await ssoSignIn(n, 'newcomer')).code, 'refused');
  assert.equal((await n('GET', '/api/auth/status')).user, null);
  assert.equal(user(ids.ana).microsoft.oid, was.oid);
  assert.ok(audit(db).some((e) => e.action === 'auth.sso-failed' && /linked to another Microsoft account/.test(e.note)));
  fake.accounts.ana = was;
  delete fake.accounts.newcomer;
});

test('always optional: passwords keep working with Microsoft sign-in on; a saved "required" reads as On', async () => {
  const { db, handle, admin, ids, user } = await company();
  await admin('PUT', '/api/security-settings/microsoft', SETTINGS());
  const juan = browser(handle);
  assert.equal((await juan('POST', '/api/auth/login', { username: 'juan', password: PW })).user?.username, 'juan');
  const ana = browser(handle);
  assert.equal((await ana('POST', '/api/auth/login', { username: 'ana', password: PW })).user?.username, 'ana');
  // A temporary password and the 2-step policy apply as always, Microsoft sign-in or not.
  user(ids.ana).mustChangePassword = true;
  assert.equal((await ana('GET', '/api/auth/status')).user.mustChangePassword, true);
  // An early 0.83 build saved "required": it is On, and passwords work.
  db.data.settings.microsoft.mode = 'required';
  assert.equal((await admin('GET', '/api/security-settings/microsoft')).mode, 'on');
  assert.deepEqual((await browser(handle)('GET', '/api/auth/status')).microsoftSignIn, { enabled: true });
  assert.equal((await browser(handle)('POST', '/api/auth/login', { username: 'juan', password: PW })).user?.username, 'juan');
  assert.equal(cleanSso({ mode: 'required' }).mode, 'on');
  assert.equal((await ssoSignIn(browser(handle), 'ana')).code, null, 'and Microsoft sign-in works');
});

test('what the browser gets: no Microsoft settings in /api/settings; the sign-in email only for administrators', async () => {
  const { db, handle, admin, ids } = await company();
  await admin('PUT', '/api/security-settings/microsoft', SETTINGS());
  const sealed = db.data.settings.microsoft.clientSecret;
  const juan = browser(handle);
  await juan('POST', '/api/auth/login', { username: 'juan', password: PW });
  const ana = browser(handle);
  await ana('POST', '/api/auth/login', { username: 'ana', password: PW });
  for (const [who, b] of [['employee', juan], ['hr', ana], ['admin', admin]]) {
    const settings = await b('GET', '/api/settings');
    assert.ok(settings && !settings.error, who);
    assert.equal(Object.hasOwn(settings, 'microsoft'), false, `${who}: no microsoft key`);
    const raw = JSON.stringify(settings);
    for (const secret of [sealed, fake.secret, fake.tenant, fake.clientId, fake.secret.slice(-4)]) assert.ok(!raw.includes(secret), `${who}: nothing of Microsoft sign-in`);
  }
  // The account's sign-in email: not in its own status, nor in what others see; administrators see it.
  const me = (await ana('GET', '/api/auth/status')).user;
  assert.equal(me.username, 'ana');
  assert.equal(Object.hasOwn(me, 'email'), false);
  assert.ok(!JSON.stringify(await ana('GET', '/api/auth/status')).includes(`ana.reyes@${DOMAIN}`));
  assert.ok(!JSON.stringify(await juan('GET', `/api/people/${ids.ana}`)).includes(`ana.reyes@${DOMAIN}`));
  assert.equal((await ana('GET', '/api/users')).status, 403);
  assert.equal((await admin('GET', '/api/users')).find((u) => u.id === ids.ana).email, `ana.reyes@${DOMAIN}`);
  assert.equal(publicUser({ id: '1', email: 'a@x.com' }).email, undefined);
});

test('Users & Access: the link shows, an administrator unlinks it (audited, signed out), accounts without an email are listed', async () => {
  const { db, handle, admin, ids, user } = await company();
  await admin('PUT', '/api/security-settings/microsoft', SETTINGS());
  const ana = browser(handle);
  assert.equal((await ssoSignIn(ana, 'ana')).code, null, JSON.stringify(audit(db).filter((e) => e.action === 'auth.sso-failed').at(-1)));
  let list = await admin('GET', '/api/users');
  const row = (id) => list.find((u) => u.id === id);
  assert.deepEqual(row(ids.ana).microsoftLinked, { at: user(ids.ana).microsoft.linkedAt, email: `ana.reyes@${DOMAIN}` });
  assert.ok(!JSON.stringify(list).includes(fake.accounts.ana.oid), 'the object id stays on the server');
  assert.equal(row(ids.ana).email, `ana.reyes@${DOMAIN}`);
  assert.equal(row(ids.juan).email, null, 'a work email on the employee record is not a sign-in email');
  assert.equal(list.find((u) => u.username === 'admin').email, null);
  assert.equal((await admin('GET', '/api/security-settings/microsoft')).accounts.noEmail, 3, 'admin, juan and boss: work emails do not count');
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
  // The next Microsoft sign-in links again by the sign-in email.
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

test('the sign-in page: Microsoft\'s button (logo, words, light and dark), the "or" line, the password form always there', () => {
  const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const login = read('public/js/views/login.js');
  const css = read('public/css/styles.css');
  for (const colour of ['#f25022', '#7fba00', '#00a4ef', '#ffb900']) assert.ok(login.includes(colour), `the four-square logo (${colour})`);
  assert.match(login, /<span>Sign in with Microsoft<\/span>/);
  assert.ok(!/Administrator\? Sign in with a password|pw-fold|show-password/.test(login), 'nothing is folded away: Microsoft sign-in is optional');
  assert.match(login, /<p class="auth-or" aria-hidden="true">or<\/p>` : ''}\s*<label class="field"><span>Username/);
  assert.match(login, /ssoErrorMessage\(msCode\)/, 'the reason comes from a fixed list, never from the address');
  assert.match(css, /\.ms-signin \{[^}]*background: #fff;[^}]*color: #5e5e5e;/);
  assert.match(css, /:root\[data-theme='dark'\] \.ms-signin \{ background: #2f2f2f;[^}]*color: #fff;/);
  assert.ok(!/<script/i.test(login) && !/on(click|load)=/.test(login), 'nothing inline: the page policy allows no inline script');
});

test('a restore keeps this server\'s Microsoft sign-in settings (the sealed secret works only here) and never reads the backup\'s', async () => {
  const a = await company();
  await a.admin('PUT', '/api/security-settings/microsoft', SETTINGS());
  await ssoSignIn(browser(a.handle), 'ana');
  const backup = await a.admin('GET', '/api/admin/export');
  assert.ok(backup.settings.microsoft, 'the backup has the other server\'s settings');
  // Server B is set up on its own (another directory, its own secret), Off.
  const b = await company();
  const other = { mode: 'off', tenantId: randomUUID(), clientId: randomUUID(), clientSecret: 'another-servers-secret-0123456789', domains: 'example.org' };
  await b.admin('PUT', '/api/security-settings/microsoft', other);
  const before = structuredClone(b.db.data.settings.microsoft);
  assert.ok(!(await b.admin('POST', '/api/admin/import', { ...backup, password: PW })).error);
  assert.deepEqual(b.db.data.settings.microsoft, before, 'B keeps its own');
  assert.equal(createSecrets(b.db.dir).open(b.db.data.settings.microsoft.clientSecret), other.clientSecret);
  assert.deepEqual((await browser(b.handle)('GET', '/api/auth/status')).microsoftSignIn, { enabled: false }, 'the backup did not turn it on');
  assert.equal(b.db.data.users.find((u) => u.id === a.ids.ana).microsoft.oid, fake.accounts.ana.oid, 'the accounts\' links come with the backup');
  // The backup's accounts replaced B's: sign in again as its administrator.
  await b.admin('POST', '/api/auth/login', { username: 'admin', password: PW });
  // A backup with Microsoft settings of a wrong shape: ignored, the restore works.
  const odd = structuredClone(backup);
  odd.settings.microsoft = { mode: { evil: true }, tenantId: 42, clientSecret: ['x'], domains: 'not-a-list' };
  const oddRestore = await b.admin('POST', '/api/admin/import', { ...odd, password: PW });
  assert.ok(!oddRestore.error, oddRestore.error);
  assert.deepEqual(b.db.data.settings.microsoft, before);
  // A server without Microsoft sign-in stays without it.
  const c = await company();
  assert.ok(!(await c.admin('POST', '/api/admin/import', { ...backup, password: PW })).error);
  assert.equal(c.db.data.settings.microsoft, undefined);
  // Erase all data keeps it too.
  await b.admin('POST', '/api/auth/login', { username: 'admin', password: PW });
  const erased = await b.admin('POST', '/api/admin/reset');
  assert.ok(!erased.error, erased.error);
  assert.deepEqual(b.db.data.settings.microsoft, before);
  assert.ok(audit(b.db).some((e) => e.action === 'data.import' && /Microsoft sign-in kept as set up on this server/.test(e.note)));
  // The rule, and how a stored value of a wrong shape is read.
  assert.deepEqual(keepServerSettings({ auditKeyedFrom: 3, microsoft: { mode: 'on' } }, { companyName: 'X', microsoft: { mode: 'off' }, auditKeyedFrom: 99 }), { companyName: 'X', auditKeyedFrom: 3, microsoft: { mode: 'on' } });
  assert.deepEqual(keepServerSettings({}, { microsoft: { mode: 'on' } }), { auditKeyedFrom: undefined });
  assert.deepEqual(cleanSso({ mode: { evil: true }, tenantId: 42, clientSecret: ['x'], domains: ['ok.com', 7, 'not a domain'] }), { mode: 'off', tenantId: '', clientId: '', domains: ['ok.com'] });
  assert.deepEqual(cleanSso(null), { mode: 'off', tenantId: '', clientId: '', domains: [] });
});

test('sign-ins in progress: at most 20 per network address and 5000 in all; expired ones pruned from the front', async () => {
  let t = 0;
  const flows = createFlows({ now: () => t, perIp: 3, max: 10 });
  for (let i = 0; i < 3; i++) flows.start('1.1.1.1');
  assert.throws(() => flows.start('1.1.1.1'), (e) => e.code === 'busy' && /More than 3/.test(e.reason));
  const f = flows.start('2.2.2.2');
  assert.equal(flows.pendingFrom('1.1.1.1'), 3);
  // Taking one (whatever the outcome) frees its place.
  assert.throws(() => flows.take(f.state, 'wrong-cookie'), (e) => e.code === 'expired');
  assert.equal(flows.pendingFrom('2.2.2.2'), 0);
  // Expired flows go at the next start, oldest first.
  t = 10 * 60000;
  flows.start('3.3.3.3');
  assert.equal(flows.size, 1);
  assert.equal(flows.pendingFrom('1.1.1.1'), 0, 'its places are free again');
  // The global cap: the oldest goes.
  t += 1;
  for (let i = 0; i < 12; i++) flows.start(`10.0.0.${i}`);
  assert.equal(flows.size, 10);
  assert.equal(flows.pendingFrom('3.3.3.3'), 0);
  // Through the route (rate limits off): the 21st start from one address goes back to the sign-in page.
  const { handle, admin } = await company();
  await admin('PUT', '/api/security-settings/microsoft', SETTINGS());
  const b = browser(handle, { ip: '10.7.7.7' });
  for (let i = 0; i < 20; i++) assert.ok((await b('GET', '/api/auth/microsoft/start')).location.startsWith(fake.base));
  assert.equal((await b('GET', '/api/auth/microsoft/start')).location, '/?sso_error=busy');
  assert.ok((await browser(handle, { ip: '10.7.7.8' })('GET', '/api/auth/microsoft/start')).location.startsWith(fake.base), 'another address is not held up');
});

test('SSO_TEST_AUTHORITY: only with NODE_ENV=test, never with COOKIE_SECURE=1, only a local http address', () => {
  const url = 'http://127.0.0.1:4567';
  assert.equal(testAuthorityFrom({ NODE_ENV: 'test', SSO_TEST_AUTHORITY: url }), url);
  assert.equal(testAuthorityFrom({ NODE_ENV: 'test', SSO_TEST_AUTHORITY: 'http://localhost:4567' }), 'http://localhost:4567');
  assert.equal(testAuthorityFrom({ SSO_TEST_AUTHORITY: url }), null, 'no NODE_ENV');
  assert.equal(testAuthorityFrom({ NODE_ENV: 'production', SSO_TEST_AUTHORITY: url }), null);
  assert.equal(testAuthorityFrom({ NODE_ENV: 'test', COOKIE_SECURE: '1', SSO_TEST_AUTHORITY: url }), null, 'never on an HTTPS site');
  for (const bad of ['https://127.0.0.1:4567', 'http://evil.example:80', 'http://127.0.0.1.evil.example:1', 'http://127.0.0.1:4567/x']) assert.equal(testAuthorityFrom({ NODE_ENV: 'test', SSO_TEST_AUTHORITY: bad }), null, bad);
  assert.equal(testAuthorityFrom({ NODE_ENV: 'test' }), null);
  const server = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  assert.match(server, /const testAuthority = testAuthorityFrom\(process\.env\);/, 'server.js uses the gate');
});

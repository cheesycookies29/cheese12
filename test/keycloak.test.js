// Sign in with Keycloak (0.83): settings, the OpenID Connect flow on the shared engine and its checks,
// how a Keycloak user is matched to a CORE account (a verified email equal to the admin-set Sign-in
// email, then the link by issuer + sub), unlinking, the fill from HR work emails, what the browser and
// a backup get, and Microsoft sign-in parked. Against a fake Keycloak on this computer
// (test/support/fake-oidc.js): nothing here reaches a real Keycloak.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { openDb } from '../server/db.js';
import { createApi, keepServerSettings } from '../server/api.js';
import { publicUser } from '../server/auth.js';
import { Redirect } from '../server/util.js';
import { createSecrets } from '../server/secrets.js';
import { normaliseIssuer, cleanKeycloak, cleanButtonText, publicKeycloak } from '../server/keycloak.js';
import { createOidcEngine } from '../server/oidc.js';
import { KC_ERRORS, KC_MODES, KC_BUTTON_DEFAULT, kcErrorMessage } from '../shared/keycloak.js';
import { MICROSOFT_OFFERED } from '../shared/sso.js';
import { AREAS } from '../shared/settings-catalog.js';
import { startFakeKeycloak, newSigningKey } from './support/fake-oidc.js';

const PW = 'Correct-Horse-42';
const DOMAIN = 'lancastertechdev.com';
const fake = await startFakeKeycloak({
  realm: 'x',
  accounts: {
    ana: { sub: randomUUID(), email: `Ana.Reyes@${DOMAIN}`, name: 'Ana Reyes' },
    juan: { sub: randomUUID(), email: `juan.cruz@${DOMAIN}`, name: 'Juan Dela Cruz' },
    nobody: { sub: randomUUID(), email: `nobody@${DOMAIN}`, name: 'Not in CORE' },
    outsider: { sub: randomUUID(), email: 'someone@example.org', name: 'Outsider' },
    unverified: { sub: randomUUID(), email: `ana.reyes@${DOMAIN}`, emailVerified: false, name: 'Unverified' },
    noemail: { sub: randomUUID(), name: 'No Email' },
    staff: { sub: randomUUID(), email: `event.staff@${DOMAIN}`, name: 'Event Staff' },
  },
});
after(() => fake.close());

const audit = (db) => fs.readFileSync(path.join(db.dir, 'audit-log.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const newDb = () => openDb(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ltdc-kc-')), 'db.json'));
const lastFailure = (db) => audit(db).filter((e) => e.action === 'auth.kc-failed').at(-1)?.note;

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
      call.lastCookies = [].concat(res.headers['Set-Cookie'] || []);
      return res.data;
    } catch (err) {
      return { status: err.status, error: err.message, code: err.code };
    }
  };
  call.jar = jar;
  return call;
}
const local = (u) => u.replace(/^https?:\/\/[^/]+/, '');
const errorOf = (location) => new URL(location, 'http://x').searchParams.get('kc_error');

// Sign in with Keycloak as `account`: Start, Keycloak's page (the fake), the callback.
async function kcSignIn(b, account, { tamper = null, error = null, iss, before = null } = {}) {
  const start = await b('GET', '/api/auth/keycloak/start');
  assert.ok(start instanceof Redirect, `start redirects (${JSON.stringify(start)})`);
  if (start.location.startsWith('/?')) return { start, code: errorOf(start.location) };
  const callback = fake.authorize(start.location, account, { error, ...(iss !== undefined ? { iss } : {}) });
  if (tamper) fake.tamper = tamper;
  before?.();
  const back = await b('GET', local(callback));
  assert.ok(back instanceof Redirect, `callback redirects (${JSON.stringify(back)})`);
  return { start, callback, back, code: back.location === '/' ? null : errorOf(back.location) };
}

const SETTINGS = (more = {}) => ({ mode: 'on', issuer: fake.issuer(), clientId: fake.clientId, clientSecret: fake.secret, ...more });

// A company: an administrator, Ana (HR; her account's sign-in email), Juan (an employee; only his
// employee record's work email), event staff (a sign-in email), and another administrator.
async function company({ rateLimits = false, allowHttpOrigin = fake.origin } = {}) {
  const db = newDb();
  const handle = createApi(db, { rateLimits, keycloak: { allowHttpOrigin, refetchMs: 0 } });
  const admin = browser(handle);
  await admin('POST', '/api/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const emp = (first, last, email) => {
    const e = { id: randomUUID(), employeeNo: `E-${first}`, firstName: first, lastName: last, email, hireDate: '2024-01-01', status: 'Active', payType: 'monthly', rate: 30000 };
    db.data.employees.push(e);
    return e;
  };
  const juanRec = emp('Juan', 'Dela Cruz', `juan.cruz@${DOMAIN}`);
  const mk = async (body) => {
    const u = await admin('POST', '/api/users', { password: PW, mustChangePassword: false, ...body });
    assert.ok(u.id, JSON.stringify(u));
    return u;
  };
  const ana = await mk({ name: 'Ana Reyes', username: 'ana', role: 'hr', email: `ana.reyes@${DOMAIN}` });
  const juan = await mk({ name: 'Juan Dela Cruz', username: 'juan', role: 'employee', employeeId: juanRec.id });
  const staff = await mk({ name: 'Event Staff', username: 'staff', role: 'eventstaff', email: `event.staff@${DOMAIN}` });
  return { db, handle, admin, emp, mk, ids: { ana: ana.id, juan: juan.id, staff: staff.id }, recs: { juan: juanRec.id }, user: (id) => db.data.users.find((u) => u.id === id) };
}
const turnOn = async (admin, more) => {
  const r = await admin('PUT', '/api/security-settings/keycloak', SETTINGS(more));
  assert.ok(!r.error, r.error);
  return r;
};

test('off by default: no button, start and callback go back to the sign-in page, settings are Off', async () => {
  const before = fake.calls.length;
  const { db, handle, admin } = await company();
  const anon = browser(handle);
  assert.deepEqual((await anon('GET', '/api/auth/status')).keycloakSignIn, { on: false });
  assert.equal((await anon('GET', '/api/auth/keycloak/start')).location, '/?kc_error=off');
  assert.equal((await anon('GET', '/api/auth/keycloak/callback?code=x&state=y')).location, '/?kc_error=off');
  const s = await admin('GET', '/api/security-settings/keycloak');
  assert.equal(s.mode, 'off');
  assert.equal(s.ready, false);
  assert.deepEqual(s.secret, { set: false });
  assert.equal(s.buttonText, '');
  assert.equal(s.redirectUri, 'http://localhost/api/auth/keycloak/callback');
  assert.deepEqual(s.modes, KC_MODES);
  assert.equal(db.data.settings.keycloak, undefined, 'nothing stored');
  assert.equal(fake.calls.length, before, 'nothing called Keycloak');
  // Passwords work as always.
  assert.equal((await browser(handle)('POST', '/api/auth/login', { username: 'ana', password: PW })).user?.username, 'ana');
});

test('settings: administrators only; the Issuer URL, client, secret, domains and button text validated; the secret never sent back', async () => {
  const { db, handle, admin } = await company();
  const ana = browser(handle);
  await ana('POST', '/api/auth/login', { username: 'ana', password: PW });
  assert.equal((await ana('GET', '/api/security-settings/keycloak')).status, 403);
  assert.equal((await ana('PUT', '/api/security-settings/keycloak', SETTINGS())).status, 403);
  assert.equal((await ana('POST', '/api/security-settings/keycloak/test', {})).status, 403);

  const put = (body) => admin('PUT', '/api/security-settings/keycloak', body);
  assert.match((await put(SETTINGS({ issuer: 'http://sso.example.com/realms/x' }))).error, /must start with https:\/\//);
  assert.match((await put(SETTINGS({ issuer: `${fake.issuer()}?x=1` }))).error, /no \? or # part/);
  assert.match((await put(SETTINGS({ issuer: 'https://sso.example.com/realms/x#top' }))).error, /no \? or # part/);
  assert.match((await put(SETTINGS({ issuer: 'https://user:pw@sso.example.com/realms/x' }))).error, /user name or password/);
  assert.match((await put(SETTINGS({ issuer: 'https://sso.example.com/' }))).error, /ending with \/realms\//);
  assert.match((await put(SETTINGS({ issuer: 'sso.example.com/realms/x' }))).error, /not a web address/);
  assert.match((await put(SETTINGS({ issuer: 'https://169.254.169.254/realms/x' }))).error, /not a Keycloak server/);
  assert.match((await put(SETTINGS({ clientId: 'core erp' }))).error, /Client ID is the client's name/);
  assert.match((await put(SETTINGS({ clientSecret: 'short' }))).error, /does not look like a client secret/);
  assert.match((await put(SETTINGS({ domains: 'gmail.com' }))).error, /not your company's own domain/);
  assert.match((await put(SETTINGS({ buttonText: 'x'.repeat(41) }))).error, /at most 40 characters/);
  assert.match((await put(SETTINGS({ buttonText: 'Sign in\u202e evil' }))).error, /plain text/);
  assert.match((await put({ mode: 'on' })).error, /fill in the Issuer URL, the Client ID and the client secret/);
  assert.match((await put({ mode: 'required' })).error, /Choose Off, or On/);
  assert.equal(db.data.settings.keycloak, undefined, 'nothing saved by a refused change');

  // Normalised: a trailing slash, or the discovery address pasted whole.
  assert.equal(normaliseIssuer('https://SSO.Example.com/realms/lancaster/'), 'https://sso.example.com/realms/lancaster');
  assert.equal(normaliseIssuer('https://sso.example.com/realms/lancaster/.well-known/openid-configuration'), 'https://sso.example.com/realms/lancaster');
  assert.equal(normaliseIssuer('https://sso.example.com:8443/auth/realms/lancaster'), 'https://sso.example.com:8443/auth/realms/lancaster');
  assert.equal(cleanButtonText('  Sign in   with  LTDC ID '), 'Sign in with LTDC ID');

  const saved = await put(SETTINGS({ issuer: `${fake.issuer()}/`, domains: `@${DOMAIN.toUpperCase()}`, buttonText: 'Sign in with LTDC ID' }));
  assert.ok(!saved.error, saved.error);
  assert.equal(saved.mode, 'on');
  assert.equal(saved.issuer, fake.issuer());
  assert.deepEqual(saved.domains, [DOMAIN]);
  assert.equal(saved.buttonText, 'Sign in with LTDC ID');
  assert.equal(saved.ready, true);
  assert.deepEqual(saved.secret, { set: true, hint: fake.secret.slice(-4), setAt: saved.secret.setAt, readable: true });
  assert.ok(!JSON.stringify(saved).includes(fake.secret), 'the secret is not sent back');
  assert.ok(!JSON.stringify(await admin('GET', '/api/security-settings/keycloak')).includes(fake.secret));
  // Changing something else keeps the secret; an empty secret is "keep the one there is".
  const again = await put({ domains: '', clientSecret: '', buttonText: '' });
  assert.equal(again.secret.hint, fake.secret.slice(-4));
  assert.deepEqual(again.domains, [], 'the domains are optional');
  assert.equal(again.ready, true);
  db.save();
  assert.ok(!fs.readFileSync(db.file, 'utf8').includes(fake.secret), 'sealed in the data file');
  assert.match(db.data.settings.keycloak.clientSecret, /^v1:/);
  assert.equal(createSecrets(db.dir).open(db.data.settings.keycloak.clientSecret), fake.secret);
  // Audited, the secret only as "replaced".
  const entries = audit(db).filter((e) => e.action === 'settings.keycloak');
  assert.equal(entries.length, 2);
  assert.deepEqual(entries[0].changes.find((c) => c.field === 'clientSecret'), { field: 'clientSecret', from: 'not set', to: 'replaced' });
  assert.ok(entries[0].changes.some((c) => c.field === 'issuer' && c.to === fake.issuer()));
  assert.ok(!fs.readFileSync(path.join(db.dir, 'audit-log.jsonl'), 'utf8').includes(fake.secret), 'never in the audit log');
  // The Settings center lists the settings that are not secret, and never the secret.
  const center = await admin('GET', '/api/admin/config');
  const listed = center.settings.filter((x) => x.area === 'keycloak').map((x) => x.path);
  assert.deepEqual(listed, ['mode', 'issuer', 'clientId', 'domains', 'buttonText']);
  assert.ok(JSON.stringify(center).includes(fake.issuer()));
  assert.ok(!JSON.stringify(center).includes(fake.secret) && !JSON.stringify(center).includes('clientSecret'));
  assert.ok(!JSON.stringify(await admin('GET', '/api/admin/config/export')).includes(fake.secret));
  // The public status: whether it is on and the button's words, nothing else.
  const status = await browser(handle)('GET', '/api/auth/status');
  assert.deepEqual(status.keycloakSignIn, { on: true, buttonText: KC_BUTTON_DEFAULT });
  assert.ok(!JSON.stringify(status).includes(fake.issuer()) && !JSON.stringify(status).includes(fake.clientId));
  // The browser's settings carry no keycloak object, for anyone.
  for (const [who, b] of [['hr', ana], ['admin', admin]]) {
    const st = await b('GET', '/api/settings');
    assert.equal(Object.hasOwn(st, 'keycloak'), false, who);
    for (const v of [fake.secret, fake.issuer(), db.data.settings.keycloak.clientSecret]) assert.ok(!JSON.stringify(st).includes(v), who);
  }
});

test('a stored value of the wrong shape is read safely; an http Issuer URL is never used outside the tests', () => {
  assert.deepEqual(cleanKeycloak({ mode: { evil: 1 }, issuer: 42, clientId: 'has space', domains: 'x', buttonText: 'a\u0000b', clientSecret: ['x'] }), { mode: 'off', issuer: '', clientId: '', domains: [], buttonText: '' });
  const s = cleanKeycloak({ mode: 'on', issuer: 'http://sso.example.com/realms/x', clientId: 'core', clientSecret: 'v1:sealed' });
  assert.deepEqual(publicKeycloak(s), { on: false }, 'http is not used');
  assert.deepEqual(publicKeycloak(s, 'http://sso.example.com'), { on: true, buttonText: KC_BUTTON_DEFAULT }, 'only at the test address');
  assert.deepEqual(publicKeycloak({ ...s, issuer: 'https://sso.example.com/realms/x?a=1' }), { on: false }, 'a malformed stored issuer');
});

test('Test the connection: the realm, its keys, the client and its secret, in plain words', async () => {
  const { admin } = await company();
  const t = (body) => admin('POST', '/api/security-settings/keycloak/test', body);
  const ok = await t({ issuer: fake.issuer(), clientId: fake.clientId, clientSecret: fake.secret });
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.deepEqual(ok.checks.map((c) => c.name), ['realm', 'keys', 'client']);
  assert.match(ok.checks[1].message, /1: RS256/, 'the encryption key is not counted');
  const wrongSecret = await t({ issuer: fake.issuer(), clientId: fake.clientId, clientSecret: 'definitely-not-the-secret' });
  assert.equal(wrongSecret.ok, false);
  assert.match(wrongSecret.checks.at(-1).message, /refused the Client ID or the client secret.*Invalid client credentials/);
  const wrongClient = await t({ issuer: fake.issuer(), clientId: 'someone-else', clientSecret: fake.secret });
  assert.match(wrongClient.checks.at(-1).message, /Check the Client ID/);
  const noRealm = await t({ issuer: `${fake.base}/realms/nope`, clientId: fake.clientId, clientSecret: fake.secret });
  assert.equal(noRealm.checks[0].ok, false);
  assert.match(noRealm.checks[0].message, /no Keycloak realm at this Issuer URL/);
  const http = await t({ issuer: 'http://sso.example.com/realms/x' });
  assert.match(http.checks[0].message, /https:\/\//);
  // The realm names another issuer (Keycloak's hostname differs from the address typed here).
  fake.discoveryTamper = (doc) => ({ ...doc, issuer: 'https://sso.internal:8443/realms/x' });
  const otherIssuer = await t({ issuer: fake.issuer(), clientId: fake.clientId, clientSecret: fake.secret });
  assert.match(otherIssuer.checks[0].message, /names another issuer \(https:\/\/sso\.internal:8443\/realms\/x\).*Frontend URL/);
  // Its token endpoint is on another address: refused, said plainly.
  fake.discoveryTamper = (doc) => ({ ...doc, token_endpoint: 'https://evil.example/token' });
  const offOrigin = await t({ issuer: fake.issuer(), clientId: fake.clientId, clientSecret: fake.secret });
  assert.match(offOrigin.checks[0].message, /token_endpoint is on another address \(https:\/\/evil\.example\).*same address as the Issuer URL/);
  fake.discoveryTamper = (doc) => ({ ...doc, code_challenge_methods_supported: ['plain'] });
  assert.match((await t({ issuer: fake.issuer() })).checks[0].message, /PKCE with S256/);
  fake.discoveryTamper = null;
  const noSecret = await t({ issuer: fake.issuer(), clientId: fake.clientId });
  assert.match(noSecret.checks.at(-1).message, /Fill in the Client ID and the client secret/);
});

test('the happy path: Keycloak → a CORE session like a password sign-in, without the 2-step code; the link is made', async () => {
  const { db, handle, admin, ids, user } = await company();
  await turnOn(admin, { buttonText: 'Sign in with LTDC ID' });
  // Ana has CORE 2-step verification: Keycloak's own checks count instead.
  user(ids.ana).twoFactor = { secret: 'x', enabledAt: new Date().toISOString(), lastStep: -1, recovery: [] };
  const b = browser(handle);
  // Signed in before as someone else in this browser: that session ends (a fresh one is made).
  await b('POST', '/api/auth/login', { username: 'juan', password: PW });
  const oldCookie = b.jar.get('ltdc_sid');
  const start = await b('GET', '/api/auth/keycloak/start');
  const cookie = b.lastCookies.find((c) => c.startsWith('ltdc_kc='));
  assert.match(cookie, /HttpOnly; SameSite=Lax; Path=\/api\/auth\/keycloak; Max-Age=600/);
  const u = new URL(start.location);
  assert.equal(`${u.origin}${u.pathname}`, `${fake.issuer()}/protocol/openid-connect/auth`, 'the realm\'s authorization endpoint');
  const q = u.searchParams;
  assert.equal(q.get('response_type'), 'code');
  assert.equal(q.get('response_mode'), 'query');
  assert.equal(q.get('scope'), 'openid email profile');
  assert.equal(q.get('client_id'), fake.clientId);
  assert.equal(q.get('code_challenge_method'), 'S256');
  assert.equal(q.get('redirect_uri'), 'http://localhost/api/auth/keycloak/callback');
  assert.equal(q.get('prompt'), null, 'Keycloak may reuse its own session');
  assert.ok(q.get('state').length >= 32 && q.get('nonce').length >= 32 && q.get('code_challenge').length === 43);
  const back = await b('GET', local(fake.authorize(start.location, 'ana')));
  assert.equal(back.location, '/');
  assert.ok(!b.jar.has('ltdc_kc'), 'the sign-in cookie is cleared');
  assert.notEqual(b.jar.get('ltdc_sid'), oldCookie);
  const me = await b('GET', '/api/auth/status');
  assert.equal(me.user.username, 'ana');
  assert.deepEqual(me.user.keycloakLinked, { at: user(ids.ana).keycloak.linkedAt, email: `ana.reyes@${DOMAIN}` });
  assert.equal(me.user.keycloak, undefined, 'the ids stay on the server');
  assert.ok(!JSON.stringify(me).includes(fake.accounts.ana.sub));
  const stale = browser(handle);
  stale.jar.set('ltdc_sid', oldCookie);
  assert.equal((await stale('GET', '/api/auth/status')).user, null, 'the old session of this browser ended');
  assert.deepEqual(Object.keys(user(ids.ana).keycloak).sort(), ['email', 'iss', 'linkedAt', 'sub']);
  assert.equal(user(ids.ana).keycloak.iss, fake.issuer());
  assert.equal(user(ids.ana).keycloak.sub, fake.accounts.ana.sub);
  const log = audit(db);
  assert.ok(log.some((e) => e.action === 'auth.kc-linked' && e.entityId === ids.ana));
  assert.ok(log.some((e) => e.action === 'auth.login' && e.entityId === ids.ana && e.note === 'Signed in with Keycloak'));
  // Juan has only a work email on his employee record (HR's): not matched until an administrator sets
  // his account's Sign-in email.
  const j = browser(handle);
  assert.equal((await kcSignIn(j, 'juan')).code, 'refused');
  assert.equal((await j('GET', '/api/auth/status')).user, null);
  assert.match(lastFailure(db), /No CORE account has the sign-in email juan.cruz@/);
  // The realm signs with ES256 now (its key rotated): fetched once, and sign-in goes on working.
  fake.rotate('ES256');
  try {
    const e = browser(handle);
    assert.equal((await kcSignIn(e, 'ana')).code, null, lastFailure(db));
    assert.equal((await e('GET', '/api/auth/status')).user.username, 'ana');
  } finally {
    fake.rotate('RS256');
  }
  // No token or code in the audit log.
  const raw = fs.readFileSync(path.join(db.dir, 'audit-log.jsonl'), 'utf8');
  assert.ok(!/eyJ[A-Za-z0-9_-]{20,}\./.test(raw), 'no token in the audit log');
});

test('state and cookie: missing, another browser\'s, replayed or unknown are refused; cancelled; another iss', async () => {
  const { db, handle, admin } = await company();
  await turnOn(admin);
  const b = browser(handle);
  assert.equal((await kcSignIn(b, 'ana', { before: () => b.jar.delete('ltdc_kc') })).code, 'expired');
  assert.match(lastFailure(db), /did not send the sign-in cookie/);
  // Started in browser A, finished in browser B (which started its own): B's cookie does not match.
  const a = browser(handle);
  const other = browser(handle);
  const startA = await a('GET', '/api/auth/keycloak/start');
  await other('GET', '/api/auth/keycloak/start');
  const cb = local(fake.authorize(startA.location, 'ana'));
  assert.equal(errorOf((await other('GET', cb)).location), 'expired');
  assert.match(lastFailure(db), /cookie does not match/);
  assert.equal((await a('GET', cb)).location, '/?kc_error=expired', 'the state is gone after one try, whatever happened');
  // A callback that worked, replayed.
  const c = browser(handle);
  const ok = await kcSignIn(c, 'ana');
  assert.equal(ok.code, null);
  const replay = browser(handle);
  replay.jar.set('ltdc_kc', 'anything');
  assert.equal((await replay('GET', local(ok.callback))).location, '/?kc_error=expired');
  assert.equal((await browser(handle)('GET', '/api/auth/keycloak/callback?code=abc&state=made-up')).location, '/?kc_error=expired');
  // Cancelled at Keycloak.
  assert.equal((await kcSignIn(browser(handle), 'ana', { error: 'access_denied' })).code, 'cancelled');
  // The answer names another issuer (a mix-up with another provider).
  assert.equal((await kcSignIn(browser(handle), 'ana', { iss: 'https://evil.example/realms/x' })).code, 'failed');
  assert.match(lastFailure(db), /another issuer \(iss\)/);
  // No iss in the answer (older Keycloak): fine.
  assert.equal((await kcSignIn(browser(handle), 'ana', { iss: null })).code, null);
  assert.equal(KC_ERRORS.expired, kcErrorMessage('expired'));
});

test('the ID token: wrong iss, aud, azp or nonce, expired, not yet valid, bad signature, algorithm not the key\'s, unknown key, typ, no sub', async () => {
  const { db, handle, admin, ids, user } = await company();
  await turnOn(admin);
  const now = Math.floor(Date.now() / 1000);
  const es = newSigningKey('ES256');
  const cases = [
    ['iss', (c) => ({ claims: { ...c, iss: `${fake.base}/realms/other` } }), /\(iss\)/],
    ['aud', (c) => ({ claims: { ...c, aud: 'another-client', azp: 'another-client' } }), /\(aud\)/],
    ['aud list without us', (c) => ({ claims: { ...c, aud: ['account', 'another'] } }), /\(aud\)/],
    ['several audiences, azp another', (c) => ({ claims: { ...c, aud: [fake.clientId, 'account'], azp: 'account' } }), /\(azp\)/],
    ['several audiences, no azp', (c) => ({ claims: { ...c, aud: [fake.clientId, 'account'], azp: undefined } }), /\(azp\)/],
    ['azp another', (c) => ({ claims: { ...c, azp: 'another-client' } }), /\(azp\)/],
    ['nonce', (c) => ({ claims: { ...c, nonce: 'someone-elses-nonce' } }), /nonce/],
    ['no nonce', (c) => ({ claims: { ...c, nonce: undefined } }), /nonce/],
    ['expired', (c) => ({ claims: { ...c, exp: now - 600, iat: now - 900 } }), /expired \(exp\)/],
    ['not yet', (c) => ({ claims: { ...c, nbf: now + 600 } }), /not valid yet/],
    ['old iat', (c) => ({ claims: { ...c, iat: now - 3600 } }), /\(iat\)/],
    ['bad signature', (c, h) => ({ header: { ...h, kid: fake.kid }, key: { ...fake.strangerKey, kid: fake.kid } }), /signature is not valid/],
    ['unknown key', () => ({ key: fake.strangerKey }), /key Keycloak does not publish for this realm/],
    ['ES256 header on the RSA key', (c, h) => ({ header: { ...h, alg: 'ES256' }, key: { ...es, kid: fake.kid } }), /algorithm \(ES256\) is not its key's \(RS256\)/],
    ['HS256', (c, h) => ({ header: { ...h, alg: 'HS256' } }), /not signed with RS256 or ES256/],
    ['none', (c, h) => ({ header: { ...h, alg: 'none' } }), /not signed with RS256 or ES256/],
    ['crit', (c, h) => ({ header: { ...h, crit: ['exp'] } }), /\(crit\)/],
    ['an access token', (c) => ({ claims: { ...c, typ: 'Bearer' } }), /not an ID token \(typ Bearer\)/],
    ['no sub', (c) => ({ claims: { ...c, sub: undefined } }), /\(sub\)/],
  ];
  for (const [name, tamper, why] of cases) {
    const b = browser(handle);
    const r = await kcSignIn(b, 'ana', { tamper });
    assert.equal(r.code, 'failed', name);
    assert.equal((await b('GET', '/api/auth/status')).user, null, `${name}: not signed in`);
    assert.match(lastFailure(db), why, name);
  }
  assert.equal(user(ids.ana).keycloak, undefined, 'no link from a refused token');
  // Several audiences with azp = this client: accepted (OpenID Connect).
  assert.equal((await kcSignIn(browser(handle), 'ana', { tamper: (c) => ({ claims: { ...c, aud: [fake.clientId, 'account'] } }) })).code, null);
  // The realm rotates its key: the new key id is fetched once, then cached.
  fake.rotate();
  const keyCalls = () => fake.calls.filter(([, p]) => p.endsWith('/protocol/openid-connect/certs')).length;
  const before = keyCalls();
  assert.equal((await kcSignIn(browser(handle), 'ana')).code, null, 'the rotated key is fetched');
  assert.equal(keyCalls(), before + 1);
  assert.equal((await kcSignIn(browser(handle), 'ana')).code, null);
  assert.equal(keyCalls(), before + 1, 'then cached');
});

test('the engine: an unknown key id fetches the keys at most once per refetchMs; short RSA keys and duplicate ids are not used', async () => {
  let t = 1000000;
  const calls = [];
  const rsa = newSigningKey('RS256');
  let keys = [{ ...rsa.jwk, kid: rsa.kid }];
  const request = async (url) => {
    calls.push(url);
    if (url.endsWith('/.well-known/openid-configuration')) return { status: 200, json: { issuer: 'https://kc.example/realms/x', authorization_endpoint: 'https://kc.example/a', token_endpoint: 'https://kc.example/t', jwks_uri: 'https://kc.example/k' } };
    return { status: 200, json: { keys } };
  };
  const engine = createOidcEngine({ label: 'Keycloak', algs: ['RS256', 'ES256'], endpointOrigin: () => 'https://kc.example', request, now: () => t, refetchMs: 60000 });
  assert.ok(await engine.keyFor('https://kc.example/realms/x', rsa.kid));
  const keyFetches = () => calls.filter((u) => u.endsWith('/k')).length;
  assert.equal(keyFetches(), 1);
  for (let i = 0; i < 5; i++) assert.equal(await engine.keyFor('https://kc.example/realms/x', `made-up-${i}`), null);
  assert.equal(keyFetches(), 1, 'made-up ids do not make CORE call out again within a minute');
  t += 60000;
  await engine.keyFor('https://kc.example/realms/x', 'made-up-again');
  assert.equal(keyFetches(), 2);
  // A 1024-bit RSA key, and two keys with one id: not used.
  const { generateKeyPairSync } = await import('node:crypto');
  const small = generateKeyPairSync('rsa', { modulusLength: 1024 }).publicKey.export({ format: 'jwk' });
  const es = newSigningKey('ES256');
  keys = [{ ...small, kid: 'small', use: 'sig' }, { ...rsa.jwk, kid: 'twice' }, { ...es.jwk, kid: 'twice' }, { ...es.jwk, kid: 'es' }];
  t += 60000;
  const { keys: read } = await engine.loadKeys('https://kc.example/realms/x');
  assert.deepEqual([...read.keys()], ['es']);
  assert.equal(read.get('es').alg, 'ES256');
});

test('matching: only a verified email equal to the admin-set Sign-in email; one generic message, the reason in the audit log', async () => {
  const { db, handle, admin, ids, user } = await company();
  await turnOn(admin);
  const tryAs = async (account, opts) => {
    const b = browser(handle);
    const r = await kcSignIn(b, account, opts);
    return { code: r.code, location: r.back?.location, user: (await b('GET', '/api/auth/status')).user };
  };
  const refused = async (account, why, opts) => {
    const r = await tryAs(account, opts);
    assert.equal(r.code, 'refused', `${account}: ${why}`);
    assert.equal(r.location, '/?kc_error=refused', 'the browser gets only the generic code');
    assert.equal(r.user, null);
    assert.match(lastFailure(db), why);
  };
  await refused('nobody', /No CORE account has the sign-in email nobody@/);
  // Ana's email, but Keycloak has not verified it: refused, and nothing linked.
  await refused('unverified', /ana.reyes@lancastertechdev.com is not verified \(email_verified\)/);
  await refused('ana', /not verified/, { tamper: (c) => ({ claims: { ...c, email_verified: 'true' } }) });
  await refused('ana', /not verified/, { tamper: (c) => ({ claims: { ...c, email_verified: undefined } }) });
  await refused('noemail', /has no email/);
  assert.equal(user(ids.ana).keycloak, undefined);
  // The allowed domains, when set.
  assert.equal((await tryAs('outsider')).code, 'refused', 'example.org has no account anyway');
  await admin('PUT', `/api/users/${ids.staff}`, { name: 'Event Staff', username: 'staff', role: 'eventstaff', active: true, email: 'someone@example.org' });
  await admin('PUT', '/api/admin/modules', { modules: { customapp: true } });
  assert.equal((await tryAs('outsider')).user?.username, 'staff', 'no domain list: any domain');
  delete user(ids.staff).keycloak;
  await admin('PUT', '/api/security-settings/keycloak', { domains: DOMAIN });
  await refused('outsider', /someone@example.org is not in an allowed domain/);
  await admin('PUT', `/api/users/${ids.staff}`, { name: 'Event Staff', username: 'staff', role: 'eventstaff', active: true, email: `event.staff@${DOMAIN}` });
  await admin('PUT', '/api/admin/modules', { modules: { customapp: false } });
  // Disabled.
  await admin('PUT', `/api/users/${ids.ana}`, { name: 'Ana Reyes', username: 'ana', role: 'hr', active: false });
  await refused('ana', /ana is disabled/);
  await admin('PUT', `/api/users/${ids.ana}`, { name: 'Ana Reyes', username: 'ana', role: 'hr', active: true });
  // Two accounts with the same sign-in email (only by editing the data file; the screens refuse it).
  user(ids.staff).email = `ana.reyes@${DOMAIN}`;
  await refused('ana', /2 CORE accounts have the sign-in email ana.reyes@/);
  user(ids.staff).email = `event.staff@${DOMAIN}`;
  // Event staff open CUSTOM APP only: refused while it is off (an account that can open nothing).
  await refused('staff', /opens no module that is on/);
  // Case-insensitive: Keycloak's "Ana.Reyes@…" signs in the account whose sign-in email is ana.reyes@….
  assert.equal((await tryAs('ana')).user?.username, 'ana');
  // The sentences: one for every refusal about the account.
  assert.equal(kcErrorMessage('refused'), "CORE couldn't sign you in with single sign-on. Ask your administrator.");
  assert.deepEqual(Object.keys(KC_ERRORS).sort(), ['busy', 'cancelled', 'expired', 'failed', 'off', 'refused']);
  assert.equal(kcErrorMessage('<script>'), KC_ERRORS.failed, 'an unknown code shows the general message');
});

test('the link: made on the first match, then issuer + sub win after an email change; a recycled email takes over nothing', async () => {
  const { db, handle, admin, ids, user } = await company();
  await turnOn(admin);
  assert.equal((await kcSignIn(browser(handle), 'ana')).code, null);
  const linkedAt = user(ids.ana).keycloak.linkedAt;
  // Ana's email changes in Keycloak (married name), even to one not yet verified: the link still finds her.
  const was = { ...fake.accounts.ana };
  fake.accounts.ana = { ...was, email: `ana.santos@${DOMAIN}` };
  const b = browser(handle);
  assert.equal((await kcSignIn(b, 'ana')).code, null);
  assert.equal((await b('GET', '/api/auth/status')).user.username, 'ana');
  assert.equal(user(ids.ana).keycloak.linkedAt, linkedAt, 'the same link');
  assert.equal(user(ids.ana).keycloak.email, `ana.santos@${DOMAIN}`, 'the verified email shown is kept current');
  fake.accounts.ana = { ...was, email: `ana.other@${DOMAIN}`, emailVerified: false };
  assert.equal((await kcSignIn(browser(handle), 'ana')).code, null, 'linked: the email does not matter');
  assert.equal(user(ids.ana).keycloak.email, `ana.santos@${DOMAIN}`, 'an unverified email is not shown');
  // Her old email goes to a new person (a new Keycloak user, verified): Ana's account stays hers.
  fake.accounts.newcomer = { sub: randomUUID(), email: `ana.reyes@${DOMAIN}`, name: 'New Ana' };
  const n = browser(handle);
  assert.equal((await kcSignIn(n, 'newcomer')).code, 'refused');
  assert.equal((await n('GET', '/api/auth/status')).user, null);
  assert.equal(user(ids.ana).keycloak.sub, was.sub);
  assert.match(lastFailure(db), /linked to another Keycloak user/);
  // A link from another realm (the company moved Keycloak) no longer counts: the first match links anew.
  user(ids.ana).keycloak = { ...user(ids.ana).keycloak, iss: 'https://old.example/realms/x', sub: 'old-sub' };
  assert.equal((await kcSignIn(browser(handle), 'newcomer')).code, null);
  assert.equal(user(ids.ana).keycloak.sub, fake.accounts.newcomer.sub);
  fake.accounts.ana = was;
  delete fake.accounts.newcomer;
});

test('a new sign-in email on a linked account: the link stays, the change is audited and said', async () => {
  const { db, handle, admin, ids, user } = await company();
  await turnOn(admin);
  assert.equal((await kcSignIn(browser(handle), 'ana')).code, null);
  const saved = await admin('PUT', `/api/users/${ids.ana}`, { name: 'Ana Reyes', username: 'ana', role: 'hr', active: true, email: `ana.santos@${DOMAIN}` });
  assert.match(saved.notice, /stays linked to the Keycloak user ana.reyes@.*choose Unlink Keycloak/);
  assert.equal(user(ids.ana).keycloak.sub, fake.accounts.ana.sub, 'nothing cleared');
  const entry = audit(db).filter((e) => e.action === 'user.update' && e.entityId === ids.ana).at(-1);
  assert.match(entry.note, /stays linked to the Keycloak user/);
  const row = (await admin('GET', '/api/users')).find((u) => u.id === ids.ana);
  assert.equal(row.email, `ana.santos@${DOMAIN}`);
  assert.equal(row.keycloakLinked.email, `ana.reyes@${DOMAIN}`);
});

test('HR changing a work email cannot cause a link; only administrators set sign-in emails', async () => {
  const { db, handle, admin, ids, recs, user } = await company();
  await turnOn(admin);
  db.data.employees.find((e) => e.id === recs.juan).email = `nobody@${DOMAIN}`;
  assert.equal((await kcSignIn(browser(handle), 'nobody')).code, 'refused');
  assert.equal(user(ids.juan).keycloak, undefined);
  const hr = browser(handle);
  await hr('POST', '/api/auth/login', { username: 'ana', password: PW });
  assert.equal((await hr('PUT', `/api/users/${ids.juan}`, { name: 'Juan', username: 'juan', role: 'employee', employeeId: recs.juan, active: true, email: `nobody@${DOMAIN}` })).status, 403);
  assert.equal((await hr('GET', '/api/security-settings/keycloak/sign-in-emails')).status, 403);
  assert.equal((await hr('POST', '/api/security-settings/keycloak/sign-in-emails', { accounts: [{ id: ids.juan, email: `nobody@${DOMAIN}` }] })).status, 403);
  assert.equal((await hr('POST', `/api/users/${ids.ana}/keycloak/unlink`)).status, 403);
  assert.equal(user(ids.juan).email ?? null, null);
});

test('Fill sign-in emails from HR work emails, for Keycloak: a preview; only ticked rows, still as shown, are applied', async () => {
  const { db, handle, admin, emp, mk, ids, recs, user } = await company();
  await turnOn(admin);
  const other = await mk({ name: 'Maria', username: 'maria', role: 'employee', employeeId: emp('Maria', 'Test', 'maria@example.org').id });
  const boss = await mk({ name: 'Boss', username: 'boss', role: 'admin', employeeId: emp('Boss', 'Test', `boss@${DOMAIN}`).id });
  // No domain list: every domain is offered (administrators' accounts never).
  let plan = await admin('GET', '/api/security-settings/keycloak/sign-in-emails');
  assert.deepEqual(plan.rows.map((r) => r.username).sort(), ['juan', 'maria']);
  assert.match(plan.skipped.find((r) => r.username === 'boss').reason, /Administrator account/);
  // With a domain list, only those.
  await admin('PUT', '/api/security-settings/keycloak', { domains: DOMAIN });
  plan = await admin('GET', '/api/security-settings/keycloak/sign-in-emails');
  assert.deepEqual(plan.rows.map((r) => r.username), ['juan']);
  assert.match(plan.skipped.find((r) => r.username === 'maria').reason, /Not in an allowed email domain/);
  assert.equal((await admin('GET', '/api/security-settings/keycloak')).accounts.fillable, 1);
  assert.match((await admin('POST', '/api/security-settings/keycloak/sign-in-emails', { accounts: [] })).error, /Tick the accounts/);
  const forged = await admin('POST', '/api/security-settings/keycloak/sign-in-emails', { accounts: [{ id: other.id, email: 'maria@example.org' }, { id: boss.id, email: `boss@${DOMAIN}` }, { id: ids.juan, email: `mallory@${DOMAIN}` }] });
  assert.equal(forged.applied, 0);
  assert.equal(forged.notApplied.length, 3);
  const applied = await admin('POST', '/api/security-settings/keycloak/sign-in-emails', { accounts: [{ id: ids.juan, email: `juan.cruz@${DOMAIN}` }] });
  assert.equal(applied.applied, 1);
  assert.equal(user(ids.juan).email, `juan.cruz@${DOMAIN}`);
  assert.equal(audit(db).filter((e) => e.action === 'user.sign-in-email').length, 1);
  const j = browser(handle);
  assert.equal((await kcSignIn(j, 'juan')).code, null);
  assert.equal((await j('GET', '/api/auth/status')).user.username, 'juan');
  void recs;
});

test('Users & Access: the link shows, an administrator unlinks it (audited, signed out), accounts without an email are counted', async () => {
  const { db, handle, admin, ids, user } = await company();
  await turnOn(admin);
  const ana = browser(handle);
  assert.equal((await kcSignIn(ana, 'ana')).code, null);
  const list = await admin('GET', '/api/users');
  const row = list.find((u) => u.id === ids.ana);
  assert.deepEqual(row.keycloakLinked, { at: user(ids.ana).keycloak.linkedAt, email: `ana.reyes@${DOMAIN}` });
  assert.ok(!JSON.stringify(list).includes(fake.accounts.ana.sub), 'the Keycloak user id stays on the server');
  const s = await admin('GET', '/api/security-settings/keycloak');
  assert.equal(s.accounts.linked, 1);
  assert.equal(s.accounts.noEmail, 2, 'admin and juan');
  assert.deepEqual(await admin('POST', `/api/users/${ids.ana}/keycloak/unlink`), { ok: true });
  assert.equal(user(ids.ana).keycloak, undefined);
  assert.equal((await ana('GET', '/api/auth/status')).user, null, 'signed out');
  assert.ok(audit(db).some((e) => e.action === 'user.keycloak-unlink' && e.entityId === ids.ana && /ana.reyes@/.test(e.note)));
  assert.match((await admin('POST', `/api/users/${ids.ana}/keycloak/unlink`)).error, /not linked/);
  // The next Keycloak sign-in links again by the sign-in email.
  assert.equal((await kcSignIn(browser(handle), 'ana')).code, null);
  assert.ok(user(ids.ana).keycloak);
  // What everyone else sees of an account: never the Keycloak ids.
  const pu = publicUser({ id: '1', keycloak: { iss: 'https://kc/realms/x', sub: 's-1', linkedAt: 'L', email: 'a@x.com' } });
  assert.deepEqual(pu.keycloakLinked, { at: 'L', email: 'a@x.com' });
  assert.ok(!JSON.stringify(pu).includes('s-1') && !JSON.stringify(pu).includes('kc/realms'));
});

test('a restore and Erase all data keep this server\'s Keycloak settings; a backup carries the links; a bad link refuses the restore', async () => {
  const a = await company();
  await turnOn(a.admin, { buttonText: 'Server A' });
  assert.equal((await kcSignIn(browser(a.handle), 'ana')).code, null);
  const backup = await a.admin('GET', '/api/admin/export');
  assert.ok(backup.settings.keycloak, 'the backup has the other server\'s settings');
  // Server B is set up on its own (another realm, its own secret), Off.
  const b = await company();
  await b.admin('PUT', '/api/security-settings/keycloak', { mode: 'off', issuer: 'https://sso.b.example/realms/b', clientId: 'core-b', clientSecret: 'another-servers-secret-0123456789' });
  const before = structuredClone(b.db.data.settings.keycloak);
  const restored = await b.admin('POST', '/api/admin/import', { ...backup, password: PW });
  assert.ok(!restored.error, restored.error);
  assert.deepEqual(b.db.data.settings.keycloak, before, 'B keeps its own');
  assert.deepEqual((await browser(b.handle)('GET', '/api/auth/status')).keycloakSignIn, { on: false }, 'the backup did not turn it on');
  assert.equal(b.db.data.users.find((u) => u.id === a.ids.ana).keycloak.sub, fake.accounts.ana.sub, 'the accounts\' links come with the backup');
  assert.ok(audit(b.db).some((e) => e.action === 'data.import' && /Keycloak and Microsoft sign-in kept as set up on this server/.test(e.note)));
  await b.admin('POST', '/api/auth/login', { username: 'admin', password: PW });
  // A server without Keycloak sign-in stays without it.
  const c = await company();
  assert.ok(!(await c.admin('POST', '/api/admin/import', { ...backup, password: PW })).error);
  assert.equal(c.db.data.settings.keycloak, undefined);
  // Erase all data keeps it too.
  const erased = await b.admin('POST', '/api/admin/reset');
  assert.ok(!erased.error, erased.error);
  assert.deepEqual(b.db.data.settings.keycloak, before);
  // A link of the wrong shape in a backup: refused, nothing changed.
  const broken = structuredClone(backup);
  broken.users.find((u) => u.id === a.ids.ana).keycloak = { iss: 'not a url', sub: '' };
  assert.match((await a.admin('POST', '/api/admin/import', { ...broken, password: PW })).error, /invalid link to a Keycloak user/);
  assert.deepEqual(keepServerSettings({ auditKeyedFrom: 3, keycloak: { mode: 'on' } }, { companyName: 'X', keycloak: { mode: 'off' } }), { companyName: 'X', auditKeyedFrom: 3, keycloak: { mode: 'on' } });
  assert.deepEqual(keepServerSettings({}, { keycloak: { mode: 'on' } }), { auditKeyedFrom: undefined });
});

test('rate limits and sign-ins in progress: the Keycloak routes count as sign-in attempts; at most 20 in progress per address', async () => {
  const { handle, admin } = await company({ rateLimits: true });
  await turnOn(admin);
  const b = browser(handle, { ip: '10.9.9.9' });
  const answers = [];
  for (let i = 0; i < 22; i++) answers.push((await b('GET', '/api/auth/keycloak/start')).location);
  assert.ok(answers.slice(0, 20).every((l) => l.startsWith(fake.base)), answers[0]);
  assert.equal(answers.at(-1), '/?kc_error=busy');
  assert.ok((await browser(handle, { ip: '10.9.9.8' })('GET', '/api/auth/keycloak/start')).location.startsWith(fake.base), 'another address is not held up');
});

test('a realm that cannot be reached: start goes back with "failed", audited; passwords still work', async () => {
  const { db, handle, admin } = await company({ allowHttpOrigin: 'http://127.0.0.1:9' });
  await admin('PUT', '/api/security-settings/keycloak', SETTINGS({ issuer: 'http://127.0.0.1:9/realms/x' }));
  const b = browser(handle);
  assert.equal((await b('GET', '/api/auth/keycloak/start')).location, '/?kc_error=failed');
  assert.match(lastFailure(db), /Could not reach Keycloak/);
  assert.equal((await b('POST', '/api/auth/login', { username: 'ana', password: PW })).user?.username, 'ana');
});

test('Microsoft sign-in is parked: no button, no section, no status, no Settings center entry; its routes answer "off"', async () => {
  assert.equal(MICROSOFT_OFFERED, false);
  const { handle, admin } = await company();
  const anon = browser(handle);
  const status = await anon('GET', '/api/auth/status');
  assert.equal(Object.hasOwn(status, 'microsoftSignIn'), false);
  assert.equal((await anon('GET', '/api/auth/microsoft/start')).location, '/?sso_error=off');
  assert.equal((await anon('GET', '/api/auth/microsoft/callback?code=x&state=y')).location, '/?sso_error=off');
  for (const [m, p] of [['GET', '/api/security-settings/microsoft'], ['PUT', '/api/security-settings/microsoft'], ['POST', '/api/security-settings/microsoft/test'], ['GET', '/api/security-settings/microsoft/sign-in-emails']]) {
    const r = await admin(m, p, { mode: 'on' });
    assert.equal(r.status, 404, `${m} ${p}`);
    assert.match(r.error, /not available in this release/);
  }
  assert.ok(!AREAS.some(([id]) => id === 'microsoft'));
  assert.ok(!(await admin('GET', '/api/admin/config')).areas.some((x) => x.id === 'microsoft'));
  const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  assert.match(read('public/js/views/login.js'), /MICROSOFT_OFFERED && ms\.enabled/);
  assert.match(read('public/js/views/admin/../settings.js'), /MICROSOFT_OFFERED \? html`<div id="ms-box">/);
  assert.match(read('public/js/views/users.js'), /MICROSOFT_OFFERED &&/);
});

test('the sign-in page: the Keycloak button (key icon, the company\'s words) above the password form, under an "or" line', () => {
  const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const login = read('public/js/views/login.js');
  assert.match(login, /<a class="btn block kc-signin" id="kc-signin" href="\$\{KEYCLOAK_START_PATH\}">\$\{icon\('key'\)\}<span>\$\{kc\.buttonText \|\| KC_BUTTON_DEFAULT\}<\/span><\/a>/);
  assert.match(login, /<p class="auth-or" aria-hidden="true">or<\/p>`[^]*?<label class="field"><span>Username/);
  assert.match(login, /kcErrorMessage\(code\)/, 'the reason comes from a fixed list, never from the address');
  assert.ok(!/<script/i.test(login) && !/on(click|load)=/.test(login), 'nothing inline: the page policy allows no inline script');
});

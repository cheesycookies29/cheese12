// Single sign-on with Keycloak (or any OpenID Connect provider), without dependencies.
//
// The authorization code flow with PKCE:
//   1. GET /api/sso/start?next=/academic/  → a state, nonce and code verifier are kept for 10 minutes
//      (the state is also in a short-lived cookie, so the answer must come back to this browser),
//      and the browser goes to Keycloak's sign-in page.
//   2. Keycloak sends the browser to GET /api/sso/callback?code&state. ATLAS exchanges the code at
//      Keycloak's token endpoint (with the client secret, server to server), checks the ID token's
//      signature against Keycloak's published keys (JWKS), its issuer, audience, expiry and nonce,
//      then finds the ATLAS account: the one already linked to this Keycloak user, else the active
//      account with the same email (verified) or username, and links it.
//   3. The session cookie is set as for a password sign-in. Signing out of ATLAS also ends the
//      Keycloak session (RP-initiated logout).
//
// Only people who already have an ATLAS account can sign in; Keycloak proves who they are, ATLAS
// decides what they may do. Settings live in data.settings.sso (ATLAS Control → Single sign-on);
// the client secret never in the data file or backups: either in the file oidc-client.secret beside
// the data file (readable by ATLAS only; written by "Set up for me", server/keycloak-admin.js), or
// in the environment (OIDC_CLIENT_SECRET). The file, when there is one, wins.
import fs from 'node:fs';
import path from 'node:path';
import { BlockList } from 'node:net';
import { lookup as dnsLookup } from 'node:dns/promises';
import { lookup as dnsLookupCallback } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { randomBytes, createHash, createPublicKey, verify as cryptoVerify } from 'node:crypto';
import { HttpError, text } from './util.js';
import { ROLES } from '../shared/roles.js';
import { provisionKeycloakClient } from './keycloak-admin.js';
import { t } from './validate.js';

export const SSO_SECRET_FILE = 'oidc-client.secret';

const fail = (msg, status = 400) => {
  throw new HttpError(status, msg);
};
export const SSO_STATE_COOKIE = 'ltdc_sso_state';
export const DEFAULT_SSO = { enabled: false, issuer: '', clientId: '', label: 'Sign in with Keycloak', matchBy: 'email', allowPasswords: true };
const NEXT_OK = ['/', '/lms/', '/admin', '/hris/', '/academic/', '/chat/'];
// Account types a Keycloak username alone may link (the first time); every other type also needs a verified, matching email.
const USERNAME_ALONE = ['student', 'guardian', 'staff'];
const b64url = (buf) => Buffer.from(buf).toString('base64url');
const fromB64url = (s) => Buffer.from(String(s), 'base64url');

export function mergeSso(s = {}) {
  return { ...DEFAULT_SSO, ...s };
}

// A small HTML page: shows a message, then goes on to `to` from this site (so the
// SameSite=Strict session cookie set with it is sent on the next request).
function page(title, message, to) {
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>${esc(title)} · ATLAS</title>
<meta http-equiv="refresh" content="0;url=${esc(to)}" /><link rel="stylesheet" href="/css/styles.css" /></head>
<body style="min-height:100vh;display:grid;place-items:center;background:var(--bg)"><div class="card" style="max-width:420px;text-align:center"><h2>${esc(title)}</h2><p class="muted">${esc(message)}</p><p><a href="${esc(to)}">Continue</a></p></div>
<script>location.replace(${JSON.stringify(to)})</script></body></html>`;
}

// ----- Where ATLAS may call Keycloak -----
// Only addresses on the internet, so the single sign-on settings cannot be used to reach machines
// on the server's own network (server-side request forgery). Two exceptions, set by whoever runs the
// server, not in the Admin panel: a Keycloak on this same machine (an issuer at localhost or
// 127.0.0.1, and then only at that address), and hosts listed in KEYCLOAK_PRIVATE_HOSTS (a campus
// Keycloak on the school's own network, for ATLAS installed on campus).
const PRIVATE = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]]) PRIVATE.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) PRIVATE.addSubnet(net, bits, 'ipv6');
export const privateAddress = (address, family) => {
  const a = String(address).toLowerCase();
  const mapped = a.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return PRIVATE.check(mapped[1], 'ipv4');
  return PRIVATE.check(a, family === 6 || a.includes(':') ? 'ipv6' : 'ipv4');
};
const LOCAL_NAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const isLocal = (host) => LOCAL_NAMES.has(String(host).toLowerCase());

// The calls to Keycloak, made with node:http(s) rather than fetch so the address check happens when
// the connection is made: the name is looked up once, inside the connection, and refused there if
// it now points to a private address (a name that answered "public" a moment ago and "private" now,
// DNS rebinding, gets nowhere). A Keycloak on this machine (localhost) and the hosts in
// KEYCLOAK_PRIVATE_HOSTS are let through, as checkOutbound decides first. No redirect is followed,
// and an answer over 2 MB is cut off.
export function pinnedFetch(allowedPrivate = new Set(), lookupImpl = dnsLookupCallback) {
  return (url, opts = {}) => new Promise((resolve, reject) => {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    const trusted = isLocal(host) || allowedPrivate.has(host);
    const lookup = (name, o, cb) => lookupImpl(name, { ...o, all: true }, (err, addresses) => {
      if (err) return cb(err);
      if (!trusted && (!addresses.length || addresses.some((a) => privateAddress(a.address, a.family)))) {
        return cb(Object.assign(new Error(`${name} points to a private address`), { code: 'EPRIVATE' }));
      }
      return o?.all ? cb(null, addresses) : cb(null, addresses[0].address, addresses[0].family);
    });
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.request(u, { method: opts.method || 'GET', headers: opts.headers || {}, lookup, signal: opts.signal }, (res) => {
      const chunks = [];
      let size = 0;
      res.on('data', (c) => {
        size += c.length;
        if (size > 2 * 1024 * 1024) return req.destroy(new Error('Keycloak\'s answer is too large'));
        chunks.push(c);
      });
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        resolve({
          status: res.statusCode, ok: res.statusCode >= 200 && res.statusCode < 300,
          headers: { get: (n) => res.headers[String(n).toLowerCase()] ?? null },
          text: async () => body, json: async () => JSON.parse(body),
        });
      });
      res.on('error', reject);
    });
    req.on('error', reject);
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

export function registerSsoRoutes(route, ctx, { startSession, secret: envSecret = process.env.OIDC_CLIENT_SECRET || '', fetchImpl = null, lookup = dnsLookup, secureCookies = false, privateHosts = String(process.env.KEYCLOAK_PRIVATE_HOSTS || '') }) {
  const allowedPrivate = new Set(privateHosts.split(',').map((h) => h.trim().toLowerCase()).filter(Boolean));
  // Tests pass a stand-in Keycloak's fetch; the server uses the address-checking one above.
  const rawFetch = fetchImpl || pinnedFetch(allowedPrivate);
  // Before every call to Keycloak (issuer is the realm the call belongs to).
  async function checkOutbound(url, issuer) {
    let u;
    let from;
    try {
      u = new URL(url);
      from = new URL(issuer);
    } catch {
      fail('Keycloak gave an address ATLAS cannot use.', 502);
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') fail('Keycloak gave an address ATLAS cannot use.', 502);
    const host = u.hostname.toLowerCase();
    if (isLocal(host) || isLocal(from.hostname)) {
      // A Keycloak on this machine: only its own address, and never a jump from a remote one.
      if (isLocal(host) && isLocal(from.hostname) && u.port === from.port) return;
      throw Object.assign(new HttpError(502, 'Keycloak gave an address on this server, which ATLAS does not call.'), { signal: 'outbound-blocked' });
    }
    if (u.protocol !== 'https:') fail('ATLAS calls Keycloak over https only.', 502);
    if (allowedPrivate.has(host)) return;
    let addresses;
    try {
      addresses = await lookup(host, { all: true, verbatim: true });
    } catch {
      fail(`Could not find Keycloak (${host}).`, 502);
    }
    if (!addresses.length || addresses.some((a) => privateAddress(a.address, a.family))) {
      throw Object.assign(new HttpError(400, `Keycloak's address (${host}) is on a private network, which ATLAS does not call from here. Use its address on the internet (or, for a Keycloak on the campus network, ask whoever runs the server to list it in KEYCLOAK_PRIVATE_HOSTS).`), { signal: 'outbound-blocked' });
    }
  }
  const guardedFetch = (issuer) => async (url, opts) => {
    await checkOutbound(url, issuer);
    return rawFetch(url, { ...opts, redirect: 'manual' }); // a redirect elsewhere is not followed
  };
  const data = () => ctx.db.data;
  // The client secret: the file beside the data file (from "Set up for me"), else the environment.
  const secretFile = ctx.db.dir ? path.join(ctx.db.dir, SSO_SECRET_FILE) : null;
  let secret = envSecret;
  let secretSource = envSecret ? 'env' : '';
  if (secretFile && fs.existsSync(secretFile)) {
    const fromFile = fs.readFileSync(secretFile, 'utf8').trim();
    if (fromFile) [secret, secretSource] = [fromFile, 'file'];
  }
  const keepSecret = (value) => {
    if (secretFile) {
      const tmp = `${secretFile}.tmp`;
      fs.writeFileSync(tmp, `${value}\n`, { mode: 0o600 });
      fs.renameSync(tmp, secretFile);
    }
    [secret, secretSource] = [value, 'file'];
  };
  const cfg = () => data().settings.sso;
  const pending = new Map(); // state → { nonce, verifier, next, redirectUri, at }
  const cache = { discovery: null, discoveryAt: 0, jwks: null, jwksAt: 0, issuer: '' };

  // issuer: the realm this call belongs to (the configured one, or the one being tested).
  // What Keycloak says when it refuses is not passed on (only the standard OAuth error code, such
  // as "invalid_client"), so these calls cannot be used to read other servers' answers.
  const getJson = async (url, opts = {}, issuer = cfg().issuer) => {
    let res;
    await checkOutbound(url, issuer);
    try {
      res = await rawFetch(url, { ...opts, redirect: 'manual', signal: AbortSignal.timeout(10000) });
    } catch (err) {
      if ((err.code || err.cause?.code) === 'EPRIVATE') throw Object.assign(new HttpError(400, `Keycloak's address (${new URL(url).hostname}) is on a private network, which ATLAS does not call from here.`), { signal: 'outbound-blocked' });
      fail(`Could not reach Keycloak (${new URL(url).host}): ${err.code || err.cause?.code || err.name || 'no answer'}`, 502);
    }
    const body = await res.json().catch(() => null);
    const code = typeof body?.error === 'string' && /^[a-z_]{1,40}$/.test(body.error) ? `: ${body.error}` : '';
    if (!res.ok) fail(`Keycloak answered ${res.status}${code}.`, 502);
    if (!body || typeof body !== 'object') fail('Keycloak did not answer with JSON.', 502);
    return body;
  };

  async function discovery(issuer = cfg().issuer, fresh = false) {
    if (!issuer) fail('Single sign-on is not set up.', 503);
    if (!fresh && cache.discovery && cache.issuer === issuer && Date.now() - cache.discoveryAt < 10 * 60 * 1000) return cache.discovery;
    const d = await getJson(`${issuer.replace(/\/$/, '')}/.well-known/openid-configuration`, {}, issuer);
    for (const k of ['issuer', 'authorization_endpoint', 'token_endpoint', 'jwks_uri']) if (!d[k]) fail(`Keycloak's configuration has no ${k}.`, 502);
    if (d.issuer.replace(/\/$/, '') !== issuer.replace(/\/$/, '')) fail(`The issuer Keycloak reports (${d.issuer}) is not the one configured (${issuer}).`, 502);
    Object.assign(cache, { discovery: d, discoveryAt: Date.now(), issuer, jwks: issuer === cache.issuer ? cache.jwks : null });
    return d;
  }

  async function keyFor(kid, alg) {
    const d = await discovery();
    const find = () => cache.jwks?.keys?.find((k) => (!kid || k.kid === kid) && (k.use || 'sig') === 'sig' && (!k.alg || k.alg === alg));
    if (!find() || Date.now() - cache.jwksAt > 60 * 60 * 1000) {
      cache.jwks = await getJson(d.jwks_uri);
      cache.jwksAt = Date.now();
    }
    const jwk = find();
    if (!jwk) fail('The ID token was signed with a key Keycloak does not publish.', 401);
    return createPublicKey({ key: jwk, format: 'jwk' });
  }

  // Check an ID token: signature (RS256/PS256/ES256), issuer, audience, time, nonce.
  async function verifyIdToken(token, nonce) {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) fail('Keycloak sent no valid ID token.', 401);
    let header;
    let claims;
    try {
      header = JSON.parse(fromB64url(parts[0]));
      claims = JSON.parse(fromB64url(parts[1]));
    } catch {
      fail('Keycloak sent an unreadable ID token.', 401);
    }
    const ALGS = { RS256: ['sha256', {}], PS256: ['sha256', { padding: 6, saltLength: 32 }], ES256: ['sha256', { dsaEncoding: 'ieee-p1363' }] };
    if (!ALGS[header.alg]) fail(`ID tokens signed with ${header.alg} are not accepted.`, 401);
    const key = await keyFor(header.kid, header.alg);
    const [hash, opts] = ALGS[header.alg];
    const ok = cryptoVerify(hash, Buffer.from(`${parts[0]}.${parts[1]}`), { key, ...opts }, fromB64url(parts[2]));
    if (!ok) fail('The ID token signature is not valid.', 401);
    const d = await discovery();
    const now = Math.floor(ctx.now().getTime() / 1000);
    const aud = [claims.aud].flat();
    if (claims.iss !== d.issuer) fail('The ID token is from another issuer.', 401);
    if (!aud.includes(cfg().clientId) || (claims.azp && claims.azp !== cfg().clientId)) fail('The ID token is for another client.', 401);
    if (!(claims.exp > now - 60)) fail('The ID token has expired. Try signing in again.', 401);
    if (claims.iat && claims.iat > now + 120) fail('The ID token is from the future: check the server clocks.', 401);
    if (claims.nonce !== nonce) fail('The sign-in response does not match this request. Try again.', 401);
    return claims;
  }

  // The ATLAS account for a Keycloak user: linked before, else by email or username.
  function accountFor(claims) {
    const subject = `${claims.iss}|${claims.sub}`;
    const all = data().users;
    let user = all.find((u) => u.ssoSubject === subject);
    if (!user) {
      if (cfg().matchBy === 'username') {
        const name = String(claims.preferred_username || '').trim().toLowerCase();
        user = name ? all.find((u) => u.username === name) : null;
        // A username alone must not hand over an account with powers (a Keycloak user who could
        // name themselves "admin" would become the administrator). Such an account is linked only
        // when Keycloak also vouches for the email on the ATLAS account.
        if (user && !USERNAME_ALONE.includes(user.role)) {
          const email = String(claims.email || '').trim().toLowerCase();
          if (!email || claims.email_verified !== true || email !== String(user.email || '').toLowerCase()) {
            fail(`To link the ${ROLES[user.role]?.label || 'staff'} account ${user.username}, your Keycloak email must be verified and the same as the email on that ATLAS account. Ask an administrator to check both.`, 403);
          }
        }
      } else {
        const email = String(claims.email || '').trim().toLowerCase();
        // Only a verified email may find an account (a missing claim counts as not verified).
        if (email && claims.email_verified !== true) fail(`Your Keycloak email ${email} is not verified yet. Verify it in Keycloak, then try again.`, 403);
        const matches = email ? all.filter((u) => String(u.email || '').toLowerCase() === email) : [];
        if (matches.length > 1) fail(`More than one ATLAS account uses ${email}. Ask the registrar to fix the duplicate.`, 409);
        user = matches[0];
      }
      if (user?.ssoSubject && user.ssoSubject !== subject) fail('That ATLAS account is linked to another Keycloak user.', 409);
    }
    const who = cfg().matchBy === 'username' ? claims.preferred_username : claims.email;
    // Job applicants are outside the school: they sign in with the password they chose, never Keycloak.
    if (user?.role === 'applicant') fail('Job applicant accounts sign in with their own username and password, not Keycloak.', 403);
    if (!user) fail(`There is no ATLAS account for ${who || 'your Keycloak user'}. Ask the registrar or HR to create one${cfg().matchBy === 'email' ? ' with this email' : ''}.`, 403);
    if (user.status === 'pending') fail('Your application is still being reviewed. You can sign in once the registrar admits you.', 403);
    if (user.status !== 'active') fail('This ATLAS account is disabled. Contact the registrar.', 403);
    if (!user.ssoSubject) {
      user.ssoSubject = subject;
      user.ssoLinkedAt = new Date().toISOString();
    }
    user.ssoName = text(claims.preferred_username || claims.email || claims.sub, 120);
    user.mustChangePassword = false; // they sign in with Keycloak; the ATLAS password is not used
    return user;
  }

  // Over HTTPS the browser keeps this cookie only as "Secure" ("__Secure-": it is for /api/sso only,
  // so it cannot be a "__Host-" cookie).
  const STATE_COOKIE = secureCookies ? `__Secure-${SSO_STATE_COOKIE}` : SSO_STATE_COOKIE;
  const stateCookie = (state, maxAge = 600) => `${STATE_COOKIE}=${state}; HttpOnly; SameSite=Lax; Path=/api/sso; Max-Age=${maxAge}${secureCookies ? '; Secure' : ''}`;

  // ----- Routes -----
  route('GET', '/api/sso/start', 'public', async ({ query, origin }) => {
    if (!cfg().enabled) fail('Single sign-on is off.', 404);
    const d = await discovery();
    for (const [k, v] of pending) if (Date.now() - v.at > 10 * 60 * 1000) pending.delete(k);
    if (pending.size > 5000) fail('Too many sign-ins in progress. Try again in a minute.', 429);
    const state = b64url(randomBytes(24));
    const nonce = b64url(randomBytes(24));
    const verifier = b64url(randomBytes(48));
    const next = NEXT_OK.includes(query.next) ? query.next : '/';
    const redirectUri = `${origin}/api/sso/callback`;
    pending.set(state, { nonce, verifier, next, redirectUri, at: Date.now() });
    const u = new URL(d.authorization_endpoint);
    for (const [k, v] of Object.entries({
      response_type: 'code', client_id: cfg().clientId, redirect_uri: redirectUri, scope: 'openid email profile',
      state, nonce, code_challenge: b64url(createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256',
    })) u.searchParams.set(k, v);
    return { raw: '', type: 'text/plain', status: 302, headers: { Location: u.toString(), 'Set-Cookie': stateCookie(state) } };
  }, { limit: 'sso' });

  route('GET', '/api/sso/callback', 'public', async ({ query, cookies, tokens, ip, agent }) => {
    const failed = (msg) => ctx.audit?.({ kind: 'signin', system: 'home', action: 'Keycloak sign-in failed', ip, agent, outcome: 'failed', detail: msg });
    const back = (msg) => (failed(msg), { raw: page('Sign-in did not finish', msg, `/?ssoError=${encodeURIComponent(msg)}`), type: 'text/html', headers: { 'Set-Cookie': stateCookie('', 0) } });
    const st = pending.get(String(query.state || ''));
    if (query.error) {
      if (st) pending.delete(query.state);
      // Only ATLAS's own words on this page: the link's error_description is anyone's text (a link
      // to this page could otherwise show a made-up message on an ATLAS page). The standard OAuth
      // error code is kept, as it helps whoever runs Keycloak.
      const code = /^[a-z_]{1,40}$/.test(String(query.error)) ? String(query.error) : 'error';
      return back(query.error === 'access_denied' ? 'Keycloak sign-in was cancelled.' : `Keycloak did not sign you in (${code}). Try again, or ask the registrar or your administrator.`);
    }
    if (!st || cookies[STATE_COOKIE] !== query.state) return back('This sign-in link has expired or was opened in another browser. Start again.');
    pending.delete(query.state);
    try {
      const d = await discovery();
      const form = new URLSearchParams({ grant_type: 'authorization_code', code: String(query.code || ''), redirect_uri: st.redirectUri, code_verifier: st.verifier, client_id: cfg().clientId });
      const headers = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' };
      if (secret) headers.Authorization = `Basic ${Buffer.from(`${encodeURIComponent(cfg().clientId)}:${encodeURIComponent(secret)}`).toString('base64')}`;
      const tok = await getJson(d.token_endpoint, { method: 'POST', headers, body: form.toString() });
      const claims = await verifyIdToken(tok.id_token, st.nonce);
      const user = accountFor(claims);
      const session = startSession(user, tokens, { sso: true, idToken: tok.id_token, ip, agent });
      ctx.audit?.({ kind: 'signin', system: 'home', action: 'Signed in with Keycloak', actor: user, target: user, ip, agent, detail: `Keycloak user ${user.ssoName || ''}`.trim() });
      ctx.db.save();
      return {
        raw: page('Signed in', `Welcome, ${user.name}.`, st.next),
        type: 'text/html',
        headers: { 'Set-Cookie': [...session, stateCookie('', 0)] },
      };
    } catch (err) {
      if (!(err instanceof HttpError) || err.status >= 500 && err.status !== 502 && err.status !== 503) console.error('SSO callback:', err);
      return back(err instanceof HttpError ? err.message : 'Something went wrong while signing in.');
    }
  }, { limit: 'sso' });

  // Where to send the browser after an ATLAS sign-out, to end the Keycloak session too.
  function logoutUrl(session, origin) {
    const d = cache.discovery;
    if (!session?.sso || !cfg().enabled || !d?.end_session_endpoint) return null;
    const u = new URL(d.end_session_endpoint);
    u.searchParams.set('client_id', cfg().clientId);
    u.searchParams.set('post_logout_redirect_uri', `${origin}/`);
    if (session.idToken) u.searchParams.set('id_token_hint', session.idToken);
    return u.toString();
  }

  // ----- Settings (ATLAS Control → Single sign-on) -----
  const view = (origin) => ({ ...cfg(), secretSet: Boolean(secret), secretSource, redirectUri: `${origin}/api/sso/callback`, postLogoutUri: `${origin}/`, linked: data().users.filter((u) => u.ssoSubject).length });
  // Keycloak is set up by administrators only, as its screen in the Admin panel is.
  const onlyAdmins = (user) => { if (user?.role !== 'admin') throw new HttpError(403, 'Only administrators set up Keycloak sign-in.'); };
  route('GET', '/api/admin/sso', 'admin:settings.edit', ({ origin, user }) => (onlyAdmins(user), view(origin)));
  // Test connection: administrators only (it makes this server call another one), a few times a
  // quarter-hour, and only to an address cleanIssuer and checkOutbound accept.
  route('POST', '/api/admin/sso/test', 'admin:settings.edit', async ({ body, user }) => {
    onlyAdmins(user);
    if (user.role !== 'admin') fail('Only an administrator can test the Keycloak connection.', 403);
    const issuer = cleanIssuer(body.issuer) || cfg().issuer;
    const d = await discovery(issuer, true);
    return { ok: true, issuer: d.issuer, authorization: d.authorization_endpoint, token: d.token_endpoint, logout: d.end_session_endpoint || null, keys: (await getJson(d.jwks_uri, {}, issuer)).keys?.length || 0 };
  }, { limit: 'outbound', body: { issuer: t.str(400) } });
  const cleanIssuer = (value) => {
    const issuer = text(value, 300).replace(/\/$/, '');
    if (issuer && !/^https?:\/\/[^\s]+$/.test(issuer)) fail('The issuer is an address like https://sso.school.edu/realms/school.');
    if (issuer.startsWith('http://') && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(`${issuer}/`)) fail('Use https for Keycloak (http only for a Keycloak on this same machine).');
    return issuer;
  };
  route('PUT', '/api/admin/sso', 'admin:settings.edit', async ({ body, origin, user }) => {
    onlyAdmins(user);
    const s = structuredClone(cfg()); // put in place only when every check has passed
    if ('issuer' in body) s.issuer = cleanIssuer(body.issuer);
    if ('clientId' in body) s.clientId = text(body.clientId, 120);
    if ('label' in body) s.label = text(body.label, 60) || DEFAULT_SSO.label;
    if ('matchBy' in body) s.matchBy = body.matchBy === 'username' ? 'username' : 'email';
    if ('allowPasswords' in body) s.allowPasswords = Boolean(body.allowPasswords);
    if ('enabled' in body) {
      if (body.enabled) {
        if (!s.issuer || !s.clientId) fail('Give the issuer and the client ID first.');
      }
      s.enabled = Boolean(body.enabled);
    }
    if (!s.enabled) s.allowPasswords = true; // passwords are the only way in without SSO
    // Switched on, or on and pointed at another realm: only at a Keycloak that answers.
    if (s.enabled && (body.enabled || s.issuer !== cfg().issuer)) await discovery(s.issuer, true);
    data().settings.sso = s;
    ctx.db.save();
    return view(origin);
  }, { body: { issuer: t.str(400), clientId: t.str(200), label: t.str(120), matchBy: t.str(20), allowPasswords: t.bool(), enabled: t.bool() } });

  // Set up for me: ATLAS creates (or fixes) its client in Keycloak with the admin API, keeps the
  // client secret, saves the connection and, if asked, switches single sign-on on. The Keycloak
  // credentials in the body are used for this request only: never stored, logged or sent back.
  route('POST', '/api/admin/sso/provision', 'admin:settings.edit', async ({ body, origin, user }) => {
    onlyAdmins(user);
    if (user.role !== 'admin') fail('Only an administrator can set up Keycloak.', 403);
    if (!origin) fail('ATLAS does not know its own address. Set PUBLIC_URL on the server.');
    const issuer = cleanIssuer(body.issuer);
    if (!issuer) fail('Give the issuer (the realm address).');
    const clientId = text(body.clientId, 120) || 'atlas';
    if (!/^[\w.@:-]+$/.test(clientId)) fail('The client ID may use letters, digits and . - _ : @ only.');
    const auth = body.auth || {};
    await discovery(issuer, true); // the realm answers before anything is changed in it
    const out = await provisionKeycloakClient({
      fetchImpl: guardedFetch(issuer), issuer, clientId, origin,
      redirectUri: `${origin}/api/sso/callback`, postLogoutUri: `${origin}/`,
      auth: { kind: auth.kind, realm: text(auth.realm, 100), username: text(auth.username, 200), password: String(auth.password || '').slice(0, 500), clientId: text(auth.clientId, 200), clientSecret: String(auth.clientSecret || '').slice(0, 500) },
    });
    keepSecret(out.secret);
    ctx.audit?.({ kind: 'access', system: 'admin', action: 'Set up Keycloak single sign-on', actor: user, ip: '', detail: `Client "${clientId}" in realm "${out.realm}"${out.changes.length ? `: ${out.changes.join(', ')}` : ''}` });
    const s = cfg();
    Object.assign(s, { issuer, clientId });
    if (body.enable !== false) s.enabled = true;
    ctx.db.save();
    console.log(`Single sign-on: Keycloak client "${clientId}" in realm "${out.realm}" set up by ${user.username}${out.changes.length ? ` (${out.changes.join(', ')})` : ' (nothing to change)'}.`);
    return { ...view(origin), done: { realm: out.realm, created: out.created, changes: out.changes } };
  }, {
    limit: 'password', audit: false,
    body: { issuer: t.str(400), clientId: t.str(200), enable: t.bool(), auth: t.obj({ kind: t.str(20), realm: t.str(200), username: t.str(400), password: t.str(1000), clientId: t.str(400), clientSecret: t.str(1000) }) },
  });

  return { logoutUrl, publicInfo: () => (cfg().enabled ? { enabled: true, label: cfg().label, passwords: cfg().allowPasswords } : { enabled: false, passwords: true }) };
}

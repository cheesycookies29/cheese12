// Sign in with Microsoft (0.83): single sign-on through Microsoft Entra ID (Microsoft 365), with
// OpenID Connect, for the company's own directory (tenant) only. Node's standard library only.
//
// The flow (authorization code with PKCE):
//   1. GET /api/auth/microsoft/start: a random state, nonce and PKCE verifier, kept here for 10
//      minutes and bound to this browser by an HttpOnly SameSite=Lax cookie; the browser goes to
//      Microsoft's sign-in page for the company's tenant (prompt=select_account).
//   2. Microsoft sends the browser back to GET /api/auth/microsoft/callback?code=…&state=… (response
//      mode "query": a plain top-level GET, which the Lax cookie travels with. "form_post" would be a
//      cross-site POST of a form, which CORE refuses on purpose for every route (JSON only, same site
//      only) and which the cookie would only travel with as SameSite=None; the code in the address is
//      single use, useless without the verifier kept here, and is never logged).
//   3. CORE checks the state against the cookie (single use), exchanges the code at the tenant's token
//      endpoint with the client secret and the verifier, and verifies the ID token itself: RS256
//      signature against the tenant's published keys, issuer, audience, tenant, times and nonce.
//   4. The token's person is matched to an existing CORE account (matchAccount below); a session is
//      made exactly as for a password sign-in.
// Every refusal goes back to the sign-in page as ?sso_error=<code> (shared/sso.js has the sentences)
// and into the audit log with the reason. Tokens, codes and the client secret are never logged.
import https from 'node:https';
import http from 'node:http';
import { randomBytes, createHash, createPublicKey, verify as verifySignature, timingSafeEqual } from 'node:crypto';
import { HttpError } from './util.js';
import { SSO_MODES, SSO_CALLBACK_PATH, SSO_START_PATH } from '../shared/sso.js';
import { confinedTo } from '../shared/roles.js';
import { moduleOn } from '../shared/modules.js';

export const MICROSOFT_AUTHORITY = 'https://login.microsoftonline.com';
export const SSO_DEFAULTS = { mode: 'off', tenantId: '', clientId: '', domains: [] };
export const SSO_COOKIE = 'ltdc_sso';
const FLOW_MS = 10 * 60000; // a sign-in at Microsoft has 10 minutes
const SKEW_S = 120; // clocks may differ by 2 minutes
const TIMEOUT_MS = 10000; // each call to Microsoft
const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DOMAIN_RE = /^(?=.{3,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const EMAIL_RE = /^[^\s@]{1,64}@([a-z0-9-]+\.)+[a-z]{2,63}$/i;
// Email services anyone can sign up to: never a company's own domain.
const PUBLIC_MAIL = new Set(['gmail.com', 'googlemail.com', 'yahoo.com', 'ymail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'icloud.com', 'me.com', 'aol.com', 'proton.me', 'protonmail.com', 'gmx.com', 'mail.com', 'zoho.com', 'yandex.com', 'onmicrosoft.com']);

// ----- Settings (Admin panel → Sign-in & security → Microsoft sign-in) -----
// Stored in settings.microsoft: mode, tenantId, clientId, domains, and the client secret sealed with
// the server key (secrets.js), with its last four characters and when it was set, for the screen.
// Read through cleanSso, so a value of the wrong shape (an edited data file) is never used as it is:
// strings stay strings, the domains a short list of strings, and the mode Off or On. An early 0.83
// build had a mode "required"; Microsoft sign-in is always optional now, so it reads as On.
const str = (v, max = 600) => (typeof v === 'string' && v.length <= max ? v : '');
export function cleanSso(raw) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const mode = r.mode === 'on' || r.mode === 'required' ? 'on' : 'off';
  const out = { mode, tenantId: str(r.tenantId, 64), clientId: str(r.clientId, 64), domains: Array.isArray(r.domains) ? r.domains.filter((d) => typeof d === 'string' && DOMAIN_RE.test(d)).slice(0, 10) : [] };
  if (str(r.clientSecret, 2048)) {
    out.clientSecret = r.clientSecret;
    out.secretHint = str(r.secretHint, 4);
    out.secretSetAt = str(r.secretSetAt, 40) || null;
  }
  return out;
}
export const ssoSettings = (db) => cleanSso(db.data.settings.microsoft);

// What may be shown or exported: everything but the secret.
export const safeSsoSettings = (s) => ({ mode: s.mode, tenantId: s.tenantId, clientId: s.clientId, domains: [...(s.domains || [])] });

// Whether sign-in with Microsoft is on and complete enough to use.
export const ssoReady = (s) => s.mode === 'on' && GUID_RE.test(s.tenantId || '') && GUID_RE.test(s.clientId || '') && Boolean(s.clientSecret) && (s.domains || []).length > 0;

// What the sign-in page may know: only whether the button shows. Passwords always work too.
export const publicSso = (s) => ({ enabled: ssoReady(s) });

// SSO_TEST_AUTHORITY (server.js): a fake Microsoft on this computer, for the browser checks only. Used
// only when NODE_ENV is "test", never with COOKIE_SECURE=1 (a real, HTTPS site), and only for an
// http://127.0.0.1 or http://localhost address; otherwise null (and the real Microsoft is used).
export function testAuthorityFrom(env = process.env) {
  const v = String(env.SSO_TEST_AUTHORITY || '');
  if (!v || env.NODE_ENV !== 'test' || env.COOKIE_SECURE === '1') return null;
  return /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(v) ? v : null;
}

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

// The settings after a change from the screen. `secrets` seals a new client secret; an empty or
// missing secret keeps the one there is. Turning it on needs every part filled in.
export function validateSsoSettings(input, current, { secrets, now = () => new Date() }) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw bad('Send the Microsoft sign-in settings as an object.');
  const out = { ...current };
  if ('tenantId' in input) {
    const t = String(input.tenantId ?? '').trim();
    if (/^(common|organizations|consumers)$/i.test(t)) throw bad('Use your company\'s Directory (tenant) ID, a code like 1b2c3d4e-0000-…, not “common”, “organizations” or “consumers”: CORE accepts only your own company\'s Microsoft accounts.');
    if (t && !GUID_RE.test(t)) throw bad('The Directory (tenant) ID is a code of 32 letters and digits in five groups, e.g. 1b2c3d4e-5f60-4a1b-9c2d-3e4f5a6b7c8d. Copy it from the app\'s Overview page in Microsoft Entra.');
    out.tenantId = t.toLowerCase();
  }
  if ('clientId' in input) {
    const c = String(input.clientId ?? '').trim();
    if (c && !GUID_RE.test(c)) throw bad('The Application (client) ID is a code of 32 letters and digits in five groups. Copy it from the app\'s Overview page in Microsoft Entra.');
    out.clientId = c.toLowerCase();
  }
  if ('domains' in input) out.domains = cleanDomains(input.domains);
  const secret = typeof input.clientSecret === 'string' ? input.clientSecret.trim() : '';
  if (secret) {
    // An Entra client secret is about 40 characters of letters, digits and ~ . _ -.
    if (secret.length < 16 || secret.length > 512 || /[\s\u0000-\u001f]/.test(secret)) throw bad('That does not look like a client secret. Copy the secret\'s Value (not its Secret ID) from Certificates & secrets in Microsoft Entra.');
    if (GUID_RE.test(secret)) throw bad('That is a Secret ID. Copy the secret\'s Value instead (shown only once, right after you add the secret in Microsoft Entra).');
    out.clientSecret = secrets.seal(secret);
    out.secretHint = secret.slice(-4);
    out.secretSetAt = now().toISOString();
  }
  if ('mode' in input) {
    if (!Object.hasOwn(SSO_MODES, input.mode)) throw bad('Choose Off, or On (alongside username and password).');
    out.mode = input.mode;
  }
  if (out.mode !== 'off') {
    const missing = [
      !out.tenantId && 'the Directory (tenant) ID', !out.clientId && 'the Application (client) ID',
      !out.clientSecret && 'the client secret', !(out.domains || []).length && 'at least one email domain',
    ].filter(Boolean);
    if (missing.length) throw bad(`To turn Microsoft sign-in on, fill in ${missing.join(', ').replace(/, ([^,]*)$/, ' and $1')}.`);
    if (!secrets.open(out.clientSecret)) throw bad('The client secret was saved on another server (a restored backup) and cannot be read here. Enter it again.');
  }
  return out;
}

// The address Microsoft sends people back to: the site's main address (in the AWS set-up, the first
// of ALLOWED_HOSTS, over HTTPS: deploy/aws/site-address), or the address CORE was opened at.
export function siteOrigin(origin) {
  const main = (process.env.ALLOWED_HOSTS || '').split(',').map((h) => h.trim()).filter(Boolean)[0];
  if (main && process.env.COOKIE_SECURE === '1') return `https://${main}`;
  return String(origin || 'http://localhost').replace(/\/+$/, '');
}
export const redirectUriFor = (origin) => `${siteOrigin(origin)}${SSO_CALLBACK_PATH}`;

// ----- Calls to Microsoft (node:https, with a time limit and a size limit) -----
export class SsoRefusal extends Error {
  // code: one of shared/sso.js SSO_ERRORS; reason: for the audit log (never a token or a code).
  constructor(code, reason) {
    super(reason);
    this.code = code;
    this.reason = reason;
  }
}
const refuse = (code, reason) => new SsoRefusal(code, reason);

export function requestJson(url, { method = 'GET', form = null, timeoutMs = TIMEOUT_MS, maxBytes = 1024 * 1024, allowHttp = false } = {}) {
  return new Promise((resolve, reject) => {
    let u;
    try {
      u = new URL(url);
    } catch {
      return reject(new Error('not a web address'));
    }
    const lib = u.protocol === 'https:' ? https : allowHttp && u.protocol === 'http:' ? http : null;
    if (!lib) return reject(new Error('only HTTPS addresses are used'));
    const body = form ? new URLSearchParams(form).toString() : null;
    let done = false;
    const finish = (fn, v) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      fn(v);
    };
    const req = lib.request(u, {
      method,
      headers: { Accept: 'application/json', 'User-Agent': 'CORE-ERP', ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) } : {}) },
    }, (res) => {
      const chunks = [];
      let size = 0;
      res.on('data', (c) => {
        size += c.length;
        if (size > maxBytes) {
          req.destroy();
          finish(reject, new Error('the answer was too large'));
        } else chunks.push(c);
      });
      res.on('end', () => {
        let json = null;
        try {
          json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } catch {}
        finish(resolve, { status: res.statusCode, json });
      });
      res.on('error', (e) => finish(reject, e));
    });
    const timer = setTimeout(() => {
      req.destroy();
      finish(reject, new Error(`no answer within ${Math.round(timeoutMs / 1000)} seconds`));
    }, timeoutMs);
    req.on('error', (e) => finish(reject, e));
    req.end(body);
  });
}

// Microsoft's error numbers (AADSTS…) that say what to fix, for the audit log and the connection test.
const AADSTS = {
  90002: 'the Directory (tenant) ID was not found',
  700016: 'the Application (client) ID is not registered in this directory',
  7000215: 'the client secret is wrong',
  7000222: 'the client secret has expired: add a new one in Microsoft Entra and enter it here',
  70008: 'the sign-in code has expired or was already used',
  54005: 'the sign-in code was already used',
  50011: 'the redirect URI does not match the one registered in Microsoft Entra',
  9002313: 'the request was not valid',
};
function microsoftError(json) {
  const code = Array.isArray(json?.error_codes) ? json.error_codes[0] : Number(String(json?.error_description || '').match(/AADSTS(\d+)/)?.[1]);
  const err = String(json?.error || 'error').replace(/[^a-z_]/gi, '').slice(0, 40);
  return AADSTS[code] ? `${AADSTS[code]} (AADSTS${code})` : `Microsoft answered "${err}"${code ? ` (AADSTS${code})` : ''}`;
}

// ----- OpenID Connect against the tenant: discovery, keys, code exchange, ID token checks -----
// authority: Microsoft's sign-in address; the tests pass a fake provider's (http://127.0.0.1:…, with
// allowHttp). refetchMs: how soon an unknown key id may fetch the keys again.
export function createOidc({ authority = MICROSOFT_AUTHORITY, allowHttp = false, request = requestJson, now = () => Date.now(), refetchMs = 60000, timeoutMs = TIMEOUT_MS } = {}) {
  const base = authority.replace(/\/+$/, '');
  const authOrigin = new URL(base).origin;
  const discoveries = new Map(); // tenant → { doc, at }
  const jwks = new Map(); // tenant → { keys: Map(kid → KeyObject), at }
  const get = (url) => request(url, { timeoutMs, allowHttp });
  const issuerOf = (tenant) => `${base}/${tenant}/v2.0`;
  const sameOrigin = (url) => {
    try {
      return new URL(url).origin === authOrigin;
    } catch {
      return false;
    }
  };

  async function discovery(tenant, { fresh = false } = {}) {
    const hit = discoveries.get(tenant);
    if (hit && !fresh && now() - hit.at < 24 * 3600000) return hit.doc;
    let res;
    try {
      res = await get(`${base}/${tenant}/v2.0/.well-known/openid-configuration`);
    } catch (e) {
      throw refuse('failed', `Could not reach Microsoft (${e.message})`);
    }
    if (res.status === 400 || res.status === 404) throw refuse('failed', `Microsoft does not know this directory: ${microsoftError(res.json)}`);
    const doc = res.json;
    if (res.status !== 200 || !doc || typeof doc !== 'object') throw refuse('failed', `Microsoft's OpenID configuration could not be read (HTTP ${res.status})`);
    if (doc.issuer !== issuerOf(tenant)) throw refuse('failed', 'Microsoft\'s OpenID configuration names another issuer');
    if (!sameOrigin(doc.jwks_uri) || !sameOrigin(doc.token_endpoint)) throw refuse('failed', 'Microsoft\'s OpenID configuration points outside Microsoft\'s sign-in address');
    discoveries.set(tenant, { doc, at: now() });
    return doc;
  }

  async function loadKeys(tenant) {
    const doc = await discovery(tenant);
    let res;
    try {
      res = await get(doc.jwks_uri);
    } catch (e) {
      throw refuse('failed', `Could not fetch Microsoft's signing keys (${e.message})`);
    }
    if (res.status !== 200 || !Array.isArray(res.json?.keys)) throw refuse('failed', `Microsoft's signing keys could not be read (HTTP ${res.status})`);
    const keys = new Map();
    for (const k of res.json.keys) {
      if (!k || k.kty !== 'RSA' || typeof k.kid !== 'string' || (k.use && k.use !== 'sig') || typeof k.n !== 'string' || typeof k.e !== 'string') continue;
      try {
        keys.set(k.kid, createPublicKey({ key: { kty: 'RSA', n: k.n, e: k.e }, format: 'jwk' }));
      } catch {}
    }
    const entry = { keys, at: now() };
    jwks.set(tenant, entry);
    return entry;
  }

  // The key for a key id: from the cache; an unknown id (Microsoft rotates its keys) fetches the keys
  // again, at most once per refetchMs, so a stream of made-up ids cannot keep CORE calling Microsoft.
  async function keyFor(tenant, kid) {
    let entry = jwks.get(tenant);
    const stale = !entry || now() - entry.at > 24 * 3600000;
    if (stale || (!entry.keys.has(kid) && now() - entry.at >= refetchMs)) entry = await loadKeys(tenant);
    return entry.keys.get(kid) || null;
  }

  // The ID token's checks. Returns its claims, or throws SsoRefusal('failed', why).
  async function verifyIdToken(token, { tenant, clientId, nonce }) {
    if (typeof token !== 'string' || token.length > 16384) throw refuse('failed', 'Microsoft sent no ID token');
    const parts = token.split('.');
    if (parts.length !== 3) throw refuse('failed', 'The ID token is not a signed token');
    let header;
    let claims;
    try {
      header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
      claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    } catch {
      throw refuse('failed', 'The ID token could not be read');
    }
    if (!header || header.alg !== 'RS256' || typeof header.kid !== 'string') throw refuse('failed', `The ID token is not signed with RS256 (alg ${String(header?.alg).slice(0, 10)})`);
    if (!claims || typeof claims !== 'object') throw refuse('failed', 'The ID token could not be read');
    const key = await keyFor(tenant, header.kid);
    if (!key) throw refuse('failed', 'The ID token is signed with a key Microsoft does not publish for this directory');
    const ok = verifySignature('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], 'base64url'));
    if (!ok) throw refuse('failed', 'The ID token\'s signature is not valid');
    if (claims.iss !== issuerOf(tenant)) throw refuse('failed', 'The ID token was issued by another directory or service (iss)');
    const aud = Array.isArray(claims.aud) && claims.aud.length === 1 ? claims.aud[0] : claims.aud;
    if (aud !== clientId) throw refuse('failed', 'The ID token is for another application (aud)');
    if (claims.tid !== tenant) throw refuse('failed', 'The ID token is from another directory (tid)');
    const t = Math.floor(now() / 1000);
    if (typeof claims.exp !== 'number' || claims.exp + SKEW_S < t) throw refuse('failed', 'The ID token has expired (exp)');
    if (claims.nbf !== undefined && (typeof claims.nbf !== 'number' || claims.nbf - SKEW_S > t)) throw refuse('failed', 'The ID token is not valid yet (nbf)');
    if (typeof claims.iat !== 'number' || claims.iat - SKEW_S > t || claims.iat < t - 15 * 60) throw refuse('failed', 'The ID token was not issued just now (iat)');
    if (typeof claims.nonce !== 'string' || !nonce || !safeEqual(claims.nonce, nonce)) throw refuse('failed', 'The ID token\'s nonce does not match this sign-in');
    if (typeof claims.oid !== 'string' || !GUID_RE.test(claims.oid)) throw refuse('failed', 'The ID token names no Microsoft account (oid)');
    return claims;
  }

  // The authorization code for tokens, at the tenant's token endpoint (client secret + PKCE verifier).
  async function exchangeCode({ tenant, clientId, clientSecret, code, verifier, redirectUri }) {
    const doc = await discovery(tenant);
    let res;
    try {
      res = await request(doc.token_endpoint, {
        method: 'POST', timeoutMs, allowHttp,
        form: { client_id: clientId, client_secret: clientSecret, grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier, scope: 'openid profile' },
      });
    } catch (e) {
      throw refuse('failed', `Could not reach Microsoft to finish the sign-in (${e.message})`);
    }
    if (res.status !== 200 || typeof res.json?.id_token !== 'string') throw refuse('failed', `Microsoft refused the sign-in code: ${microsoftError(res.json)}`);
    return res.json.id_token;
  }

  const authorizeUrl = (tenant, params) => `${base}/${tenant}/oauth2/v2.0/authorize?${new URLSearchParams(params)}`;

  // Admin panel → Test the connection: the directory's configuration, its keys, and the app and its
  // secret (a client-credentials request, whose token is thrown away). Plain answers, step by step.
  async function test({ tenantId, clientId, clientSecret }) {
    const checks = [];
    const step = (name, ok, message) => checks.push({ name, ok, message });
    try {
      const doc = await discovery(tenantId, { fresh: true });
      step('directory', true, `Found your directory at Microsoft (${doc.issuer}).`);
    } catch (e) {
      step('directory', false, `${e.reason || e.message}. Check the Directory (tenant) ID, and that this server can reach login.microsoftonline.com.`);
      return { ok: false, checks };
    }
    try {
      const { keys } = await loadKeys(tenantId);
      if (!keys.size) throw refuse('failed', 'Microsoft published no signing keys');
      step('keys', true, `Read Microsoft's signing keys (${keys.size}).`);
    } catch (e) {
      step('keys', false, `${e.reason || e.message}.`);
      return { ok: false, checks };
    }
    if (!clientId || !clientSecret) {
      step('app', false, 'Fill in the Application (client) ID and the client secret to test them too.');
      return { ok: false, checks };
    }
    try {
      const doc = await discovery(tenantId);
      const res = await request(doc.token_endpoint, { method: 'POST', timeoutMs, allowHttp, form: { client_id: clientId, client_secret: clientSecret, grant_type: 'client_credentials', scope: 'https://graph.microsoft.com/.default' } });
      if (res.status === 200 && res.json?.access_token) step('app', true, 'The Application (client) ID and the client secret work.');
      else step('app', false, `The app or its secret was refused: ${microsoftError(res.json)}.`);
    } catch (e) {
      step('app', false, `Could not reach Microsoft to check the app (${e.message}).`);
    }
    return { ok: checks.every((c) => c.ok), checks };
  }

  return { discovery, keyFor, verifyIdToken, exchangeCode, authorizeUrl, test, issuerOf };
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

// ----- Sign-ins in progress: state → { nonce, verifier, binding, ip, expires } (single use) -----
// At most `max` in all and `perIp` from one network address (a flood of starts from one address
// cannot push out everyone else's). Every flow lives FLOW_MS, so the Map's order (oldest first) is
// also the order they expire in: pruning looks only at the expired ones at the front, never at all.
const b64 = (n) => randomBytes(n).toString('base64url');
const sha = (s) => createHash('sha256').update(String(s)).digest();
export function createFlows({ now = () => Date.now(), max = 5000, perIp = 20 } = {}) {
  const flows = new Map();
  const byIp = new Map(); // ip → flows in progress
  const drop = (state) => {
    const f = flows.get(state);
    if (!f) return null;
    flows.delete(state);
    const n = (byIp.get(f.ip) || 1) - 1;
    if (n > 0) byIp.set(f.ip, n);
    else byIp.delete(f.ip);
    return f;
  };
  const prune = () => {
    for (const [k, f] of flows) {
      if (f.expires > now()) break;
      drop(k);
    }
    // Still full (a flood of starts from many addresses): forget the oldest.
    while (flows.size >= max) drop(flows.keys().next().value);
  };
  return {
    // Throws SsoRefusal('busy') when this address has perIp sign-ins in progress already.
    start(ip = '') {
      prune();
      const key = String(ip || '');
      if ((byIp.get(key) || 0) >= perIp) throw refuse('busy', `More than ${perIp} Microsoft sign-ins in progress from this network address`);
      const flow = { state: b64(24), nonce: b64(24), verifier: b64(32), binding: b64(32) };
      flows.set(flow.state, { nonce: flow.nonce, verifier: flow.verifier, binding: sha(flow.binding), ip: key, expires: now() + FLOW_MS });
      byIp.set(key, (byIp.get(key) || 0) + 1);
      return { ...flow, challenge: createHash('sha256').update(flow.verifier).digest('base64url') };
    },
    // The flow for a state, once: taken out whatever the outcome. Throws SsoRefusal('expired').
    take(state, cookie) {
      const f = typeof state === 'string' && state.length <= 100 ? drop(state) : null;
      if (!f) throw refuse('expired', 'Unknown or already used sign-in (state)');
      if (f.expires <= now()) throw refuse('expired', 'The sign-in at Microsoft took longer than 10 minutes');
      if (!cookie) throw refuse('expired', 'The browser did not send the sign-in cookie back');
      if (!timingSafeEqual(sha(cookie), f.binding)) throw refuse('expired', 'The sign-in was started in another browser or window (cookie does not match)');
      return f;
    },
    get size() {
      return flows.size;
    },
    pendingFrom: (ip) => byIp.get(String(ip || '')) || 0,
  };
}

export function ssoCookie(value, { secure = false, clear = false } = {}) {
  return `${SSO_COOKIE}=${clear ? '' : value}; HttpOnly; SameSite=Lax; Path=/api/auth/microsoft; Max-Age=${clear ? 0 : FLOW_MS / 1000}${secure || process.env.COOKIE_SECURE === '1' ? '; Secure' : ''}`;
}

// ----- Which CORE account a Microsoft account signs in -----
// Only an account's Sign-in email (Users & Access → Edit) is matched, and only administrators set it
// (users.manage is theirs alone). It is compared only with the Microsoft account's sign-in name (its
// UPN: the upn / preferred_username claims), which the directory's administrators give out. Never the
// `email` claim (in many directories people or apps can set it, to any address), and never an
// employee record's work email (HR edits those): administrators can copy work emails over once, after
// a look, with "Fill sign-in emails from HR work emails" (planSignInEmails below).
export const signInEmailOf = (user) => (typeof user?.email === 'string' && user.email ? user.email.toLowerCase() : null);

// Guests and accounts of other identity providers, refused whatever optional claims the token
// carries: a guest's sign-in name always has #EXT# (preferred_username is in every v2.0 ID token);
// acct 1 is a guest; idp names the provider that signed the person in when it is not this directory.
export function guestReason(claims) {
  const names = [claims.upn, claims.preferred_username].filter((x) => typeof x === 'string');
  if (names.some((x) => x.toUpperCase().includes('#EXT#'))) return 'A guest account of the directory (#EXT# in its sign-in name)';
  if (claims.acct !== undefined && claims.acct !== 0 && claims.acct !== '0') return `A guest account of the directory (acct ${String(claims.acct).slice(0, 8)})`;
  if (claims.idp !== undefined && claims.idp !== claims.iss && claims.idp !== `https://sts.windows.net/${claims.tid}/`) return `An account from another identity provider (idp ${String(claims.idp).slice(0, 80)})`;
  return null;
}

// The Microsoft account's sign-in name (UPN), lower case, in an allowed domain; or throws
// SsoRefusal('refused').
export function claimUpn(claims, domains) {
  const names = [claims.upn, claims.preferred_username].filter((x) => x !== undefined && x !== null);
  if (names.some((x) => typeof x !== 'string')) throw refuse('refused', 'The Microsoft sign-in name is not text');
  const lower = [...new Set(names.map((x) => x.trim().toLowerCase()))];
  if (!lower.length || !lower[0]) throw refuse('refused', 'The Microsoft account has no sign-in name (preferred_username / upn)');
  if (lower.length > 1) throw refuse('refused', `The Microsoft sign-in names differ (upn ${lower[0].slice(0, 80)}, preferred_username ${lower[1].slice(0, 80)})`);
  const upn = lower[0];
  if (upn.length > 254 || !EMAIL_RE.test(upn)) throw refuse('refused', `The Microsoft sign-in name ${upn.slice(0, 80)} is not an email address`);
  if (!domains.includes(upn.split('@')[1])) throw refuse('refused', `Sign-in name ${upn} is not in an allowed domain`);
  return upn;
}

// Returns { user, linked } (linked: this sign-in made the link) or throws SsoRefusal('refused').
//  1. An account already linked to this Microsoft account (object id + tenant): that one, whatever
//     the Microsoft account's sign-in name is now.
//  2. Otherwise the one account whose Sign-in email is the Microsoft account's sign-in name, in an
//     allowed domain, and that is not linked to another Microsoft account of the directory (so a name
//     that passes to someone new cannot reach the account of the person who had it).
export function matchAccount(db, claims, s) {
  const why = guestReason(claims);
  if (why) throw refuse('refused', why);
  const { oid, tid } = claims;
  const users = db.data.users;
  const byLink = users.find((u) => u.microsoft?.oid === oid && u.microsoft?.tid === tid);
  if (byLink) return { user: byLink, linked: false };
  const upn = claimUpn(claims, s.domains || []);
  const matches = users.filter((u) => signInEmailOf(u) === upn);
  if (!matches.length) throw refuse('refused', `No CORE account has the sign-in email ${upn}`);
  if (matches.length > 1) throw refuse('refused', `${matches.length} CORE accounts have the sign-in email ${upn} (${matches.map((u) => u.username).join(', ')})`);
  const user = matches[0];
  // Linked before, in the same directory, to someone else: refused. A link from another directory (the
  // company moved to a new tenant) no longer counts.
  if (user.microsoft?.oid && user.microsoft.tid === tid && user.microsoft.oid !== oid) throw refuse('refused', `${user.username} is linked to another Microsoft account; ${upn} now belongs to a different one`);
  return { user, linked: true };
}

// Admin panel → Microsoft sign-in → Fill sign-in emails from HR work emails: which accounts would get
// their employee record's work email as their Sign-in email, and which are left as they are, and why.
// Nothing changes until an administrator confirms rows (sso-routes.js applies only rows that are still
// exactly as proposed).
export function planSignInEmails(db, s) {
  const domains = s.domains || [];
  const users = db.data.users;
  const empById = new Map((db.data.employees || []).map((e) => [e.id, e]));
  const taken = new Map();
  for (const u of users) if (signInEmailOf(u)) taken.set(signInEmailOf(u), u);
  const candidates = [];
  const skipped = [];
  for (const u of users) {
    const emp = u.employeeId ? empById.get(u.employeeId) : null;
    if (!emp) continue;
    const work = typeof emp.email === 'string' ? emp.email.trim().toLowerCase() : '';
    const row = { id: u.id, username: u.username, name: u.name, role: u.role, active: u.active !== false, current: signInEmailOf(u), proposed: work || null, linked: Boolean(u.microsoft?.oid) };
    const skip = (reason) => skipped.push({ ...row, reason });
    if (u.role === 'admin') skip('Administrator account: type its sign-in email yourself (Users & Access → Edit).');
    else if (!work) skip('Its employee record has no work email.');
    else if (row.current === work) skip('Already set to this email.');
    else if (row.current) skip('Already has another sign-in email. Change it in Users & Access if it is wrong.');
    else if (work.length > 254 || !EMAIL_RE.test(work)) skip('The work email is not a valid address.');
    else if (!domains.includes(work.split('@')[1])) skip(domains.length ? `Not in an allowed email domain (${domains.join(', ')}).` : 'No allowed email domains are set yet.');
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

// Whether the account may open anything at all (Event staff open CUSTOM APP only, if it is on).
export function opensSomething(db, user) {
  const only = confinedTo(user);
  return !only || only.some((m) => moduleOn(db.data.modules, m));
}

// The sign-in name to show in the audit log for a Microsoft account.
export const claimLabel = (claims) => String((typeof claims?.preferred_username === 'string' && claims.preferred_username) || (typeof claims?.upn === 'string' && claims.upn) || claims?.oid || 'Microsoft account').slice(0, 64);

export { SSO_START_PATH, SSO_CALLBACK_PATH, GUID_RE, EMAIL_RE };

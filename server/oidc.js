// The OpenID Connect engine (0.83): what every "Sign in with …" provider shares. Node's standard
// library only. Written for Sign in with Microsoft and reviewed twice there; Sign in with Keycloak uses
// the same engine. A provider (server/sso.js for Microsoft, server/keycloak.js for Keycloak) supplies
// only what differs: its name in messages, the signing algorithms it accepts, the origin its endpoints
// must be on, how to read its error answers, and its own claim checks (Microsoft's tid and oid,
// Keycloak's typ and sub).
//
// What is here:
//   requestJson     a call out with node:https: a time limit, a size limit, no redirects followed, and
//                   HTTPS only (plain HTTP only for the tests' fake provider on this computer)
//   SsoRefusal      a refusal with a code for the sign-in page (shared/sso.js, shared/keycloak.js) and
//                   a reason for the audit log (never a token, a code or a secret)
//   createOidcEngine  discovery (cached a day), the signing keys (cached by key id, refetched for an
//                   unknown id at most once per refetchMs), the code exchange, and the ID token checks:
//                   the algorithm pinned to the key's, the signature, iss exactly, aud (and azp), exp,
//                   nbf and iat with 2 minutes of skew, the nonce, then the provider's own checks
//   createFlows     sign-ins in progress: state, nonce, PKCE verifier and a browser binding, single use,
//                   10 minutes, at most `perIp` from one network address and `max` in all
//   flowCookie      the HttpOnly SameSite=Lax cookie that binds a sign-in to the browser that started it
import https from 'node:https';
import http from 'node:http';
import dns from 'node:dns';
import net from 'node:net';
import { randomBytes, createHash, createPublicKey, verify as verifySignature, timingSafeEqual } from 'node:crypto';

export const FLOW_MS = 10 * 60000; // a sign-in at the provider has 10 minutes
const SKEW_S = 120; // clocks may differ by 2 minutes
export const TIMEOUT_MS = 10000; // each call to the provider

export class SsoRefusal extends Error {
  // code: a sign-in page code (shared/sso.js SSO_ERRORS, shared/keycloak.js KC_ERRORS); reason: for
  // the audit log (never a token, a code or a secret).
  constructor(code, reason) {
    super(reason);
    this.code = code;
    this.reason = reason;
  }
}
export const refuse = (code, reason) => new SsoRefusal(code, reason);

// ----- Addresses CORE never calls (security review, 0.83) -----
// An administrator types the Keycloak address, so a mistyped or hostile name must not reach this
// computer or the cloud's instance metadata: loopback, "this host", link-local (169.254.0.0/16 holds
// EC2's metadata service, fe80::/10), the AWS IPv6 metadata address, and IPv4-mapped forms of those.
// Private networks (10/8, 172.16/12, 192.168/16) stay allowed: an in-house Keycloak is common. The
// check runs on the address actually connected to (the lookup below), so DNS rebinding is covered.
export function blockedAddress(raw) {
  let a = String(raw || '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  const mapped = a.match(/^(?:0{0,4}:){0,5}:?ffff:(.+)$/);
  if (mapped && net.isIPv6(a)) {
    const rest = mapped[1];
    if (net.isIPv4(rest)) a = rest;
    else {
      const h = rest.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
      if (h) {
        const hi = parseInt(h[1], 16), lo = parseInt(h[2], 16);
        a = `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
      }
    }
  }
  if (net.isIPv4(a)) {
    const [p, q] = a.split('.').map(Number);
    return p === 127 || p === 0 || (p === 169 && q === 254);
  }
  if (net.isIPv6(a)) {
    if (a === '::' || a === '::1' || /^0{0,4}(:0{0,4}){0,6}:0{0,3}1?$/.test(a)) return true;
    if (/^fe[89ab][0-9a-f]?:/.test(a)) return true;
    if (a === 'fd00:ec2::254') return true;
    return false;
  }
  return false;
}
function guardedLookup(hostname, options, callback) {
  dns.lookup(hostname, options, (err, address, family) => {
    if (err) return callback(err);
    const list = Array.isArray(address) ? address : [{ address, family }];
    const bad = list.find((x) => blockedAddress(x.address));
    if (bad) return callback(Object.assign(new Error(`${hostname} points to an address CORE does not call (${bad.address})`), { code: 'EADDRBLOCKED' }));
    callback(null, address, family);
  });
}

// ----- Calls out (node:https, with a time limit and a size limit; redirects are not followed) -----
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
    // Outside the tests' local fake provider: never this computer, link-local or cloud metadata.
    const guard = lib === https;
    if (guard && net.isIP(u.hostname.replace(/^\[|\]$/g, '')) && blockedAddress(u.hostname)) return reject(new Error(`${u.hostname} is an address CORE does not call`));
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
      ...(guard ? { lookup: guardedLookup } : {}),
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

export function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

// The signing algorithms the engine can check, and the kind of key each needs. ES256 signatures in a
// JWS are r and s side by side (64 bytes), which node:crypto reads with dsaEncoding 'ieee-p1363'.
const ALGS = {
  RS256: { kty: 'RSA', verify: (data, key, sig) => verifySignature('sha256', data, key, sig) },
  ES256: { kty: 'EC', crv: 'P-256', verify: (data, key, sig) => sig.length === 64 && verifySignature('sha256', data, { key, dsaEncoding: 'ieee-p1363' }, sig) },
};

// One published key as { key, alg }, or null when the engine does not use it: not for signing (use
// "enc"), an algorithm not accepted, or a key that cannot be read. A key without "alg" takes the one
// its type implies (RSA → RS256, EC P-256 → ES256); a token must then be signed with exactly that.
function readJwk(k, algs) {
  if (!k || typeof k !== 'object' || typeof k.kid !== 'string' || !k.kid || k.kid.length > 200) return null;
  if (k.use !== undefined && k.use !== 'sig') return null;
  const alg = k.alg !== undefined ? k.alg : k.kty === 'RSA' ? 'RS256' : k.kty === 'EC' && k.crv === 'P-256' ? 'ES256' : null;
  const spec = ALGS[alg];
  if (!spec || !algs.includes(alg) || k.kty !== spec.kty || (spec.crv && k.crv !== spec.crv)) return null;
  try {
    const jwk = spec.kty === 'RSA' ? { kty: 'RSA', n: k.n, e: k.e } : { kty: 'EC', crv: k.crv, x: k.x, y: k.y };
    if (Object.values(jwk).some((v) => typeof v !== 'string')) return null;
    const key = createPublicKey({ key: jwk, format: 'jwk' });
    // RSA keys shorter than 2048 bits are not trusted.
    if (spec.kty === 'RSA' && !(key.asymmetricKeyDetails?.modulusLength >= 2048)) return null;
    return { key, alg };
  } catch {
    return null;
  }
}

// ----- The engine: one per provider -----
// label: the provider's name in messages ("Microsoft", "Keycloak"). keyScope: what its keys belong to,
// for a message (" for this directory", " for this realm"). algs: the signing algorithms accepted.
// endpointOrigin(issuer): the only origin its authorize, token and keys endpoints may be on.
// describeError(json): the provider's error answer in words. notFound(json): a discovery answered 400
// or 404. allowHttp: plain HTTP (the tests' fake provider only). refetchMs: how soon an unknown key id
// may fetch the keys again.
export function createOidcEngine({
  label, keyScope = '', algs = ['RS256'], endpointOrigin, describeError = (json) => `${label} answered "${String(json?.error || 'error').replace(/[^a-z_]/gi, '').slice(0, 40)}"`,
  notFound = null, allowHttp = false, request = requestJson, now = () => Date.now(), refetchMs = 60000, timeoutMs = TIMEOUT_MS,
} = {}) {
  const discoveries = new Map(); // issuer → { doc, at }
  const jwks = new Map(); // issuer → { keys: Map(kid → { key, alg }), at }
  const get = (url) => request(url, { timeoutMs, allowHttp });
  const schemes = allowHttp ? ['https:', 'http:'] : ['https:'];
  // An endpoint the discovery document names: a plain web address on the expected origin.
  const endpointProblem = (url, expected) => {
    let u;
    try {
      u = new URL(url);
    } catch {
      return 'is not a web address';
    }
    if (!schemes.includes(u.protocol)) return `is not an HTTPS address (${u.protocol.replace(':', '')})`;
    if (u.username || u.password || u.hash) return 'is not a plain web address';
    if (u.origin !== expected) return `is on another address (${u.origin}) than ${expected}`;
    return null;
  };

  async function discovery(issuer, { fresh = false } = {}) {
    const hit = discoveries.get(issuer);
    if (hit && !fresh && now() - hit.at < 24 * 3600000) return hit.doc;
    let res;
    try {
      res = await get(`${issuer}/.well-known/openid-configuration`);
    } catch (e) {
      throw refuse('failed', `Could not reach ${label} (${e.message})`);
    }
    if ((res.status === 400 || res.status === 404) && notFound) throw refuse('failed', notFound(res.json, res.status));
    const doc = res.json;
    if (res.status !== 200 || !doc || typeof doc !== 'object' || Array.isArray(doc)) throw refuse('failed', `${label}'s OpenID configuration could not be read (HTTP ${res.status})`);
    if (doc.issuer !== issuer) throw refuse('failed', `${label}'s OpenID configuration names another issuer (${String(doc.issuer).slice(0, 200)})`);
    const expected = endpointOrigin(issuer);
    for (const name of ['authorization_endpoint', 'token_endpoint', 'jwks_uri']) {
      const problem = endpointProblem(doc[name], expected);
      if (problem) throw refuse('failed', `${label}'s OpenID configuration points outside its own address: its ${name} ${problem}`);
    }
    discoveries.set(issuer, { doc, at: now() });
    return doc;
  }

  async function loadKeys(issuer) {
    const doc = await discovery(issuer);
    let res;
    try {
      res = await get(doc.jwks_uri);
    } catch (e) {
      throw refuse('failed', `Could not fetch ${label}'s signing keys (${e.message})`);
    }
    if (res.status !== 200 || !Array.isArray(res.json?.keys)) throw refuse('failed', `${label}'s signing keys could not be read (HTTP ${res.status})`);
    const keys = new Map();
    const twice = new Set();
    for (const k of res.json.keys.slice(0, 100)) {
      const read = readJwk(k, algs);
      if (!read) continue;
      // Two keys with one id: neither is used (which one signed would be a guess).
      if (keys.has(k.kid)) twice.add(k.kid);
      keys.set(k.kid, read);
    }
    for (const kid of twice) keys.delete(kid);
    const entry = { keys, at: now() };
    jwks.set(issuer, entry);
    return entry;
  }

  // The key for a key id: from the cache; an unknown id (the provider rotates its keys) fetches the
  // keys again, at most once per refetchMs, so a stream of made-up ids cannot keep CORE calling out.
  async function keyFor(issuer, kid) {
    let entry = jwks.get(issuer);
    // An hour at most (security review): a key the provider retired stops being trusted soon after.
    const stale = !entry || now() - entry.at > 3600000;
    if (stale || (!entry.keys.has(kid) && now() - entry.at >= refetchMs)) entry = await loadKeys(issuer);
    return entry.keys.get(kid) || null;
  }

  // The ID token's checks. Returns its claims, or throws SsoRefusal('failed', why).
  // singleAudience: aud must name this application alone (Microsoft). check(claims): the provider's own.
  async function verifyIdToken(token, { issuer, clientId, nonce, singleAudience = false, check = null }) {
    if (typeof token !== 'string' || token.length > 16384) throw refuse('failed', `${label} sent no ID token`);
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
    if (!header || typeof header !== 'object' || !algs.includes(header.alg) || typeof header.kid !== 'string') throw refuse('failed', `The ID token is not signed with ${algs.join(' or ')} (alg ${String(header?.alg).slice(0, 10)})`);
    if (header.crit !== undefined) throw refuse('failed', 'The ID token has critical header parameters CORE does not know (crit)');
    if (!claims || typeof claims !== 'object' || Array.isArray(claims)) throw refuse('failed', 'The ID token could not be read');
    const found = await keyFor(issuer, header.kid);
    if (!found) throw refuse('failed', `The ID token is signed with a key ${label} does not publish${keyScope}`);
    // The algorithm is the key's, never the token's choice.
    if (found.alg !== header.alg) throw refuse('failed', `The ID token's algorithm (${header.alg}) is not its key's (${found.alg})`);
    let ok = false;
    try {
      ok = ALGS[found.alg].verify(Buffer.from(`${parts[0]}.${parts[1]}`), found.key, Buffer.from(parts[2], 'base64url'));
    } catch {
      ok = false;
    }
    if (!ok) throw refuse('failed', 'The ID token\'s signature is not valid');
    if (claims.iss !== issuer) throw refuse('failed', 'The ID token was issued by another directory or service (iss)');
    const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!auds.length || auds.some((a) => typeof a !== 'string') || !auds.includes(clientId) || (singleAudience && auds.length !== 1)) throw refuse('failed', 'The ID token is for another application (aud)');
    // Several audiences: the token must say it was issued to this application (azp). When azp is
    // there, it must be this application whatever the audiences.
    if ((auds.length > 1 || claims.azp !== undefined) && claims.azp !== clientId) throw refuse('failed', 'The ID token was issued to another application (azp)');
    const t = Math.floor(now() / 1000);
    if (typeof claims.exp !== 'number' || claims.exp + SKEW_S < t) throw refuse('failed', 'The ID token has expired (exp)');
    if (claims.nbf !== undefined && (typeof claims.nbf !== 'number' || claims.nbf - SKEW_S > t)) throw refuse('failed', 'The ID token is not valid yet (nbf)');
    if (typeof claims.iat !== 'number' || claims.iat - SKEW_S > t || claims.iat < t - 15 * 60) throw refuse('failed', 'The ID token was not issued just now (iat)');
    if (typeof claims.nonce !== 'string' || !nonce || !safeEqual(claims.nonce, nonce)) throw refuse('failed', 'The ID token\'s nonce does not match this sign-in');
    check?.(claims);
    return claims;
  }

  // A form sent to the token endpoint, as it was answered ({ status, json }); throws when unreachable.
  async function tokenRequest(issuer, form) {
    const doc = await discovery(issuer);
    return request(doc.token_endpoint, { method: 'POST', timeoutMs, allowHttp, form });
  }

  // The authorization code for tokens (client secret + PKCE verifier). Returns the ID token.
  async function exchangeCode({ issuer, clientId, clientSecret, code, verifier, redirectUri, extra = {} }) {
    let res;
    try {
      res = await tokenRequest(issuer, { client_id: clientId, client_secret: clientSecret, grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier, ...extra });
    } catch (e) {
      if (e instanceof SsoRefusal) throw e;
      throw refuse('failed', `Could not reach ${label} to finish the sign-in (${e.message})`);
    }
    if (res.status !== 200 || typeof res.json?.id_token !== 'string') throw refuse('failed', `${label} refused the sign-in code: ${describeError(res.json)}`);
    return res.json.id_token;
  }

  return { discovery, loadKeys, keyFor, verifyIdToken, tokenRequest, exchangeCode, describeError, label };
}

// ----- Sign-ins in progress: state → { nonce, verifier, binding, ip, expires } (single use) -----
// At most `max` in all and `perIp` from one network address (a flood of starts from one address
// cannot push out everyone else's). Every flow lives FLOW_MS, so the Map's order (oldest first) is
// also the order they expire in: pruning looks only at the expired ones at the front, never at all.
const b64 = (n) => randomBytes(n).toString('base64url');
const sha = (s) => createHash('sha256').update(String(s)).digest();
export function createFlows({ now = () => Date.now(), max = 5000, perIp = 20, label = 'Microsoft' } = {}) {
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
      if ((byIp.get(key) || 0) >= perIp) throw refuse('busy', `More than ${perIp} ${label} sign-ins in progress from this network address`);
      const flow = { state: b64(24), nonce: b64(24), verifier: b64(32), binding: b64(32) };
      flows.set(flow.state, { nonce: flow.nonce, verifier: flow.verifier, binding: sha(flow.binding), ip: key, expires: now() + FLOW_MS });
      byIp.set(key, (byIp.get(key) || 0) + 1);
      return { ...flow, challenge: createHash('sha256').update(flow.verifier).digest('base64url') };
    },
    // The flow for a state, once: taken out whatever the outcome. Throws SsoRefusal('expired').
    take(state, cookie) {
      const f = typeof state === 'string' && state.length <= 100 ? drop(state) : null;
      if (!f) throw refuse('expired', 'Unknown or already used sign-in (state)');
      if (f.expires <= now()) throw refuse('expired', `The sign-in at ${label} took longer than 10 minutes`);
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

// The cookie that binds a sign-in to this browser: HttpOnly, SameSite=Lax (it must travel with the
// provider's top-level redirect back), only on the provider's own /api/auth/<provider> paths, 10 minutes.
export function flowCookie(name, path, value, { secure = false, clear = false } = {}) {
  return `${name}=${clear ? '' : value}; HttpOnly; SameSite=Lax; Path=${path}; Max-Age=${clear ? 0 : FLOW_MS / 1000}${secure || process.env.COOKIE_SECURE === '1' ? '; Secure' : ''}`;
}

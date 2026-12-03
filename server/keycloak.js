// Sign in with Keycloak (0.83): single sign-on through the company's own Keycloak realm, with OpenID
// Connect, on CORE's reviewed engine (server/oidc.js, written for Sign in with Microsoft). Node's
// standard library only. Off until an administrator sets it up; always optional (passwords keep working).
//
// The flow (authorization code with PKCE), server/keycloak-routes.js:
//   1. GET /api/auth/keycloak/start: a random state, nonce and PKCE verifier (S256), kept 10 minutes and
//      bound to this browser by an HttpOnly SameSite=Lax cookie on /api/auth/keycloak only; the browser
//      goes to the realm's authorization endpoint (from its discovery document), scope "openid email
//      profile", response_mode=query. Keycloak may reuse its own session: that is fine.
//   2. Keycloak sends the browser back to GET /api/auth/keycloak/callback?code=…&state=…&iss=… (a plain
//      top-level GET, which the Lax cookie travels with). An iss there must be the realm's.
//   3. CORE checks the state against the cookie (single use), exchanges the code at the realm's token
//      endpoint (client secret + verifier), and verifies the ID token itself: RS256 or ES256 as the
//      realm's key says, the signature, iss exactly, aud contains the client id (azp the client id),
//      exp/nbf/iat with skew, the nonce, typ "ID", sub.
//   4. The person is matched to an existing CORE account (matchKeycloakAccount below); a session is made
//      as for a password sign-in. CORE's 2-step code is not asked: Keycloak's own checks count.
//
// Discovery is read from {issuer}/.well-known/openid-configuration; its issuer must be the configured
// Issuer URL exactly, and its authorization, token and keys endpoints must be on the Issuer URL's own
// address (https, same host and port), which is Keycloak's default. The Issuer URL is set by an
// administrator only, so the addresses CORE calls out to are an administrator's choice: calls go with
// node:https only, a 10-second time limit, a 1 MB size limit, and no redirects followed.
import { HttpError } from './util.js';
import { KC_MODES, KC_BUTTON_DEFAULT, KC_BUTTON_MAX, KEYCLOAK_CALLBACK_PATH } from '../shared/keycloak.js';
import { refuse, requestJson, createOidcEngine, flowCookie, TIMEOUT_MS } from './oidc.js';
import { cleanDomains, cleanStoredDomains, siteOrigin, signInEmailOf, EMAIL_RE, asciiLower } from './sso-accounts.js';

export const KC_DEFAULTS = { mode: 'off', issuer: '', clientId: '', domains: [], buttonText: '' };
export const KC_COOKIE = 'ltdc_kc';
export const KC_COOKIE_PATH = '/api/auth/keycloak';
// A client id as Keycloak allows and people write them (core-erp, ltdc-core…): visible characters.
const CLIENT_ID_RE = /^[\x21-\x7e]{1,255}$/;
// Characters that have no place in a button's words: control characters and the ones that reorder
// or hide text (bidirectional overrides, zero-width).
const HIDDEN_CHARS = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/;

const bad = (msg) => new HttpError(400, msg);
const str = (v, max) => (typeof v === 'string' && v.length <= max ? v : '');

// ----- The Issuer URL -----
// The realm's address, e.g. https://sso.example.com/realms/lancaster (older Keycloak: …/auth/realms/…).
// HTTPS only (plain HTTP only at allowHttpOrigin: the tests' fake Keycloak on this computer); no user
// name or password, no ? or # part; a trailing slash or a pasted /.well-known/openid-configuration is
// taken off. Returns the normalised address, or throws a plain message.
export function normaliseIssuer(input, { allowHttpOrigin = null } = {}) {
  let v = String(input ?? '').trim();
  if (!v) return '';
  if (v.length > 300) throw bad('The Issuer URL is too long (300 characters at most).');
  if (/\s/.test(v)) throw bad('The Issuer URL has spaces in it. Copy it again from Keycloak.');
  if (v.includes('?') || v.includes('#')) throw bad('The Issuer URL has no ? or # part. It is the realm\'s address, e.g. https://sso.example.com/realms/lancaster.');
  v = v.replace(/\/\.well-known\/openid-configuration\/?$/, '');
  let u;
  try {
    u = new URL(v);
  } catch {
    throw bad('The Issuer URL is not a web address. It looks like https://sso.example.com/realms/lancaster.');
  }
  if (u.username || u.password) throw bad('The Issuer URL must not have a user name or password in it.');
  const httpOk = u.protocol === 'http:' && allowHttpOrigin && u.origin === allowHttpOrigin;
  if (u.protocol !== 'https:' && !httpOk) throw bad('The Issuer URL must start with https://. CORE talks to Keycloak only over HTTPS.');
  if (/^169\.254\./.test(u.hostname) || u.hostname === '[fd00:ec2::254]') throw bad('That address is not a Keycloak server.');
  const path = u.pathname.replace(/\/+$/, '');
  if (!/\/realms\/[^/]+$/.test(path)) throw bad('Use the realm\'s address, ending with /realms/ and the realm\'s name, e.g. https://sso.example.com/realms/lancaster. Keycloak shows it as "issuer" under Realm settings → Endpoints → OpenID Endpoint Configuration.');
  return `${u.origin}${path}`;
}
// Whether a stored Issuer URL may be used: as normaliseIssuer would leave it.
export function issuerAllowed(issuer, allowHttpOrigin = null) {
  try {
    return Boolean(issuer) && normaliseIssuer(issuer, { allowHttpOrigin }) === issuer;
  } catch {
    return false;
  }
}

// The button's words: plain text, spaces tidied, at most KC_BUTTON_MAX characters; '' means the default.
export function cleanButtonText(input) {
  const v = String(input ?? '').replace(/\s+/g, ' ').trim();
  if (HIDDEN_CHARS.test(v)) throw bad('The button text can only be plain text.');
  if (v.length > KC_BUTTON_MAX) throw bad(`The button text is at most ${KC_BUTTON_MAX} characters.`);
  return v;
}

// ----- Settings (Admin panel → Sign-in & security → Keycloak sign-in) -----
// Stored in settings.keycloak: mode, issuer, clientId, domains, buttonText, and the client secret sealed
// with the server key (secrets.js), with its last four characters and when it was set, for the screen.
// Read through cleanKeycloak, so a value of the wrong shape (an edited data file) is never used as is.
export function cleanKeycloak(raw) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const clientId = str(r.clientId, 255);
  let buttonText = '';
  try {
    buttonText = cleanButtonText(str(r.buttonText, 200));
  } catch {}
  const out = {
    mode: r.mode === 'on' ? 'on' : 'off',
    issuer: str(r.issuer, 300),
    clientId: CLIENT_ID_RE.test(clientId) ? clientId : '',
    domains: cleanStoredDomains(r.domains),
    buttonText,
  };
  if (str(r.clientSecret, 2048)) {
    out.clientSecret = r.clientSecret;
    out.secretHint = str(r.secretHint, 4);
    out.secretSetAt = str(r.secretSetAt, 40) || null;
  }
  return out;
}
export const keycloakSettings = (db) => cleanKeycloak(db.data.settings.keycloak);

// What may be shown or exported: everything but the secret.
export const safeKeycloakSettings = (s) => ({ mode: s.mode, issuer: s.issuer, clientId: s.clientId, domains: [...(s.domains || [])], buttonText: s.buttonText || '' });

// Whether Keycloak sign-in is on and complete enough to use (the email domains are optional).
export const keycloakReady = (s, allowHttpOrigin = null) => s.mode === 'on' && issuerAllowed(s.issuer, allowHttpOrigin) && Boolean(s.clientId) && Boolean(s.clientSecret);

// What the sign-in page may know: whether the button shows, and its words. Passwords always work too.
export const publicKeycloak = (s, allowHttpOrigin = null) => (keycloakReady(s, allowHttpOrigin) ? { on: true, buttonText: s.buttonText || KC_BUTTON_DEFAULT } : { on: false });

// The settings after a change from the screen. `secrets` seals a new client secret; an empty or missing
// secret keeps the one there is. Turning it on needs the Issuer URL, the client id and the secret.
export function validateKeycloakSettings(input, current, { secrets, allowHttpOrigin = null, now = () => new Date() }) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw bad('Send the Keycloak sign-in settings as an object.');
  const out = { ...current };
  if ('issuer' in input) out.issuer = normaliseIssuer(input.issuer, { allowHttpOrigin });
  if ('clientId' in input) {
    const c = String(input.clientId ?? '').trim();
    if (c && !CLIENT_ID_RE.test(c)) throw bad('The Client ID is the client\'s name in Keycloak (Clients → Client ID), e.g. core-erp: letters, digits and signs, no spaces.');
    out.clientId = c;
  }
  if ('domains' in input) out.domains = cleanDomains(input.domains);
  if ('buttonText' in input) out.buttonText = cleanButtonText(input.buttonText);
  const secret = typeof input.clientSecret === 'string' ? input.clientSecret.trim() : '';
  if (secret) {
    // A Keycloak client secret is 32 letters and digits (Clients → the client → Credentials).
    if (secret.length < 16 || secret.length > 512 || /[\s\u0000-\u001f\u007f]/.test(secret)) throw bad('That does not look like a client secret. Copy the Client Secret from the client\'s Credentials tab in Keycloak.');
    out.clientSecret = secrets.seal(secret);
    out.secretHint = secret.slice(-4);
    out.secretSetAt = now().toISOString();
  }
  if ('mode' in input) {
    if (!Object.hasOwn(KC_MODES, input.mode)) throw bad('Choose Off, or On (alongside username and password).');
    out.mode = input.mode;
  }
  if (out.mode !== 'off') {
    const missing = [!out.issuer && 'the Issuer URL', !out.clientId && 'the Client ID', !out.clientSecret && 'the client secret'].filter(Boolean);
    if (missing.length) throw bad(`To turn Keycloak sign-in on, fill in ${missing.join(', ').replace(/, ([^,]*)$/, ' and $1')}.`);
    if (!secrets.open(out.clientSecret)) throw bad('The client secret was saved on another server (a restored backup) and cannot be read here. Enter it again.');
  }
  return out;
}

// The address Keycloak sends people back to: the site's main address (sso-accounts.js siteOrigin).
export const keycloakRedirectUri = (origin) => `${siteOrigin(origin)}${KEYCLOAK_CALLBACK_PATH}`;

export const keycloakCookie = (value, opts) => flowCookie(KC_COOKIE, KC_COOKIE_PATH, value, opts);

// Keycloak's error answers ({ error, error_description }) in words: both are Keycloak's own, never a
// secret; control characters are taken out and the length is kept short for the audit log.
function keycloakError(json) {
  const err = String(json?.error || 'error').replace(/[^a-z_]/gi, '').slice(0, 40);
  const desc = typeof json?.error_description === 'string' ? json.error_description.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 160) : '';
  return `Keycloak answered "${err}"${desc ? ` (${desc})` : ''}`;
}

// ----- OpenID Connect against the realm, on the shared engine (server/oidc.js) -----
// allowHttp: plain HTTP to the tests' fake Keycloak (only when allowHttpOrigin is set, by the tests or
// SSO_TEST_AUTHORITY). refetchMs: how soon an unknown key id may fetch the keys again.
export function createKeycloak({ allowHttp = false, request = requestJson, now = () => Date.now(), refetchMs = 60000, timeoutMs = TIMEOUT_MS } = {}) {
  const engine = createOidcEngine({
    label: 'Keycloak', keyScope: ' for this realm', algs: ['RS256', 'ES256'], endpointOrigin: (issuer) => new URL(issuer).origin,
    describeError: keycloakError, notFound: (json, status) => `There is no Keycloak realm at this Issuer URL (HTTP ${status})`,
    allowHttp, request, now, refetchMs, timeoutMs,
  });

  // Where the browser goes to sign in: the realm's authorization endpoint with the request's parameters.
  async function authorizeUrl(issuer, params) {
    const doc = await engine.discovery(issuer);
    const u = new URL(doc.authorization_endpoint);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    return u.toString();
  }

  // The ID token's checks. Returns its claims, or throws SsoRefusal('failed', why).
  const verifyIdToken = (token, { issuer, clientId, nonce }) => engine.verifyIdToken(token, {
    issuer, clientId, nonce,
    check: (claims) => {
      // Keycloak marks its ID tokens typ "ID" (an access token says "Bearer").
      if (claims.typ !== undefined && claims.typ !== 'ID') throw refuse('failed', `The token is not an ID token (typ ${String(claims.typ).slice(0, 20)})`);
      if (typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 255) throw refuse('failed', 'The ID token names no Keycloak user (sub)');
    },
  });

  const exchangeCode = ({ issuer, clientId, clientSecret, code, verifier, redirectUri }) => engine.exchangeCode({ issuer, clientId, clientSecret, code, verifier, redirectUri });

  // Admin panel → Test the connection: the realm's configuration, its signing keys, and the client and
  // its secret. The last is a call to the token endpoint with a made-up sign-in code: Keycloak checks
  // the client and its secret first, so "invalid_grant" (the code) means they work, and "invalid_client"
  // or "unauthorized_client" means they do not. Nothing is signed in. Plain answers, step by step.
  async function test({ issuer, clientId, clientSecret, redirectUri }) {
    const checks = [];
    const step = (name, ok, message) => checks.push({ name, ok, message });
    let doc;
    try {
      doc = await engine.discovery(issuer, { fresh: true });
      const pkce = doc.code_challenge_methods_supported;
      if (Array.isArray(pkce) && !pkce.includes('S256')) throw refuse('failed', 'The realm does not offer PKCE with S256 (code_challenge_methods_supported)');
      step('realm', true, `Found the realm at Keycloak (${doc.issuer}).`);
    } catch (e) {
      const why = e.reason || e.message;
      const hint = /another issuer/.test(why)
        ? ' Copy the issuer exactly as Keycloak shows it (Realm settings → Endpoints → OpenID Endpoint Configuration), or set the realm\'s Frontend URL so Keycloak names this address.'
        : /outside its own address/.test(why)
          ? ' CORE needs Keycloak\'s endpoints on the same address as the Issuer URL (Keycloak\'s default). Behind a reverse proxy, set Keycloak\'s hostname (or the realm\'s Frontend URL) to the public address.'
          : ` Check the Issuer URL, and that this server can reach ${new URL(issuer).host} over HTTPS.`;
      step('realm', false, `${why}.${hint}`);
      return { ok: false, checks };
    }
    try {
      const { keys } = await engine.loadKeys(issuer);
      if (!keys.size) throw refuse('failed', 'Keycloak publishes no RS256 or ES256 signing key for this realm (Realm settings → Keys: keep an active rsa-generated or ecdsa-generated key)');
      const algs = [...new Set([...keys.values()].map((k) => k.alg))].join(', ');
      step('keys', true, `Read the realm's signing keys (${keys.size}: ${algs}).`);
    } catch (e) {
      step('keys', false, `${e.reason || e.message}.`);
      return { ok: false, checks };
    }
    if (!clientId || !clientSecret) {
      step('client', false, 'Fill in the Client ID and the client secret to test them too.');
      return { ok: false, checks };
    }
    try {
      const res = await engine.tokenRequest(issuer, {
        client_id: clientId, client_secret: clientSecret, grant_type: 'authorization_code',
        code: 'core-connection-test', redirect_uri: redirectUri, code_verifier: 'core-connection-test-0123456789-abcdefghijklmnop',
      });
      const err = String(res.json?.error || '');
      if (res.status === 400 && err === 'invalid_grant') step('client', true, 'Keycloak accepted the Client ID and the client secret.');
      else if (err === 'invalid_client' || err === 'unauthorized_client' || res.status === 401) {
        const notAllowed = /not allowed|standard flow/i.test(String(res.json?.error_description || ''));
        step('client', false, notAllowed
          ? `The client may not sign people in with a code: ${keycloakError(res.json)}. In Keycloak, turn on Standard flow for the client.`
          : `Keycloak refused the Client ID or the client secret: ${keycloakError(res.json)}. Check the Client ID, that Client authentication is On, and copy the secret again from the client's Credentials tab.`);
      } else step('client', false, `Keycloak's answer was not the expected one (HTTP ${res.status}): ${keycloakError(res.json)}.`);
    } catch (e) {
      step('client', false, `Could not reach Keycloak to check the client (${e.reason || e.message}).`);
    }
    return { ok: checks.every((c) => c.ok), checks };
  }

  return { discovery: engine.discovery, loadKeys: engine.loadKeys, keyFor: engine.keyFor, authorizeUrl, verifyIdToken, exchangeCode, test };
}

// ----- Which CORE account a Keycloak user signs in -----
// Returns { user, linked } (linked: this sign-in made the link) or throws SsoRefusal('refused').
//  1. An account already linked to this Keycloak user (issuer + sub): that one, whatever the user's
//     email is now (a changed email does not matter).
//  2. Otherwise, only when Keycloak says the email is verified (email_verified true): the one account
//     whose Sign-in email (set by an administrator in Users & Access) is that email, case-insensitive,
//     in an allowed domain when there are any, and not linked to another user of this realm (so an
//     email that passes to someone new cannot reach the account of the person who had it).
export function matchKeycloakAccount(db, claims, s) {
  const { iss, sub } = claims;
  const users = db.data.users;
  const byLink = users.find((u) => u.keycloak?.iss === iss && u.keycloak?.sub === sub);
  if (byLink) return { user: byLink, linked: false };
  if (claims.email === undefined || claims.email === null) throw refuse('refused', 'The Keycloak user has no email (add the email scope / mapper to the client)');
  if (typeof claims.email !== 'string') throw refuse('refused', 'The Keycloak email is not text');
  const rawEmail = claims.email.trim();
  if (rawEmail.length > 254 || !EMAIL_RE.test(rawEmail)) throw refuse('refused', `The Keycloak email ${JSON.stringify(rawEmail.slice(0, 80))} is not a plain (ASCII) email address`);
  const email = asciiLower(rawEmail);
  if (claims.email_verified !== true) throw refuse('refused', `The Keycloak email ${email} is not verified (email_verified)`);
  const domains = s.domains || [];
  if (domains.length && !domains.includes(email.split('@')[1])) throw refuse('refused', `Email ${email} is not in an allowed domain`);
  const matches = users.filter((u) => signInEmailOf(u) === email);
  if (!matches.length) throw refuse('refused', `No CORE account has the sign-in email ${email}`);
  if (matches.length > 1) throw refuse('refused', `${matches.length} CORE accounts have the sign-in email ${email} (${matches.map((u) => u.username).join(', ')})`);
  const user = matches[0];
  // Linked before, in this realm, to someone else: refused. A link from another realm (the company moved
  // to a new Keycloak) no longer counts.
  if (user.keycloak?.sub && user.keycloak.iss === iss && user.keycloak.sub !== sub) throw refuse('refused', `${user.username} is linked to another Keycloak user; ${email} now belongs to a different one`);
  return { user, linked: true };
}

// The name to show in the audit log for a Keycloak user.
export const keycloakLabel = (claims) => String((typeof claims?.email === 'string' && claims.email) || (typeof claims?.preferred_username === 'string' && claims.preferred_username) || claims?.sub || 'Keycloak user').slice(0, 64);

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
import { HttpError } from './util.js';
import { SSO_MODES, SSO_CALLBACK_PATH, SSO_START_PATH } from '../shared/sso.js';
import { SsoRefusal, refuse, requestJson, createOidcEngine, createFlows, flowCookie, TIMEOUT_MS } from './oidc.js';
import { cleanDomains, cleanStoredDomains, siteOrigin, testAuthorityFrom, signInEmailOf, planSignInEmails as planFor, opensSomething, EMAIL_RE, asciiLower } from './sso-accounts.js';

// Since 0.83 (Sign in with Keycloak) the protocol is in server/oidc.js, shared by both providers, and
// CORE's side of matching (sign-in emails, the fill from HR) in server/sso-accounts.js. What is left
// here is Microsoft's: its settings, its directory (tenant), its error numbers and its claims.
// Microsoft sign-in is parked in this release (shared/sso.js MICROSOFT_OFFERED): server/sso-routes.js
// then answers "off", and nothing of it shows.
export const MICROSOFT_AUTHORITY = 'https://login.microsoftonline.com';
export const SSO_DEFAULTS = { mode: 'off', tenantId: '', clientId: '', domains: [] };
export const SSO_COOKIE = 'ltdc_sso';
const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  const out = { mode, tenantId: str(r.tenantId, 64), clientId: str(r.clientId, 64), domains: cleanStoredDomains(r.domains) };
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

const bad = (msg) => new HttpError(400, msg);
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

// The address Microsoft sends people back to: the site's main address (sso-accounts.js siteOrigin).
export const redirectUriFor = (origin) => `${siteOrigin(origin)}${SSO_CALLBACK_PATH}`;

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

// ----- OpenID Connect against the tenant, on the shared engine (server/oidc.js) -----
// authority: Microsoft's sign-in address; the tests pass a fake provider's (http://127.0.0.1:…, with
// allowHttp). The tenant's issuer is {authority}/{tenant}/v2.0, and its endpoints must be on the
// authority's origin. Only RS256, a single audience, and the token's tid and oid.
export function createOidc({ authority = MICROSOFT_AUTHORITY, allowHttp = false, request = requestJson, now = () => Date.now(), refetchMs = 60000, timeoutMs = TIMEOUT_MS } = {}) {
  const base = authority.replace(/\/+$/, '');
  const authOrigin = new URL(base).origin;
  const issuerOf = (tenant) => `${base}/${tenant}/v2.0`;
  const engine = createOidcEngine({
    label: 'Microsoft', keyScope: ' for this directory', algs: ['RS256'], endpointOrigin: () => authOrigin, describeError: microsoftError,
    notFound: (json) => `Microsoft does not know this directory: ${microsoftError(json)}`,
    allowHttp, request, now, refetchMs, timeoutMs,
  });
  const discovery = (tenant, opts) => engine.discovery(issuerOf(tenant), opts);
  const keyFor = async (tenant, kid) => (await engine.keyFor(issuerOf(tenant), kid))?.key || null;

  // The ID token's checks. Returns its claims, or throws SsoRefusal('failed', why).
  const verifyIdToken = (token, { tenant, clientId, nonce }) => engine.verifyIdToken(token, {
    issuer: issuerOf(tenant), clientId, nonce, singleAudience: true,
    check: (claims) => {
      if (claims.tid !== tenant) throw refuse('failed', 'The ID token is from another directory (tid)');
      if (typeof claims.oid !== 'string' || !GUID_RE.test(claims.oid)) throw refuse('failed', 'The ID token names no Microsoft account (oid)');
    },
  });

  // The authorization code for tokens, at the tenant's token endpoint (client secret + PKCE verifier).
  const exchangeCode = ({ tenant, clientId, clientSecret, code, verifier, redirectUri }) => engine.exchangeCode({ issuer: issuerOf(tenant), clientId, clientSecret, code, verifier, redirectUri, extra: { scope: 'openid profile' } });

  const authorizeUrl = (tenant, params) => `${base}/${tenant}/oauth2/v2.0/authorize?${new URLSearchParams(params)}`;

  // Admin panel → Test the connection: the directory's configuration, its keys, and the app and its
  // secret (a client-credentials request, whose token is thrown away). Plain answers, step by step.
  async function test({ tenantId, clientId, clientSecret }) {
    const checks = [];
    const step = (name, ok, message) => checks.push({ name, ok, message });
    const issuer = issuerOf(tenantId);
    try {
      const doc = await engine.discovery(issuer, { fresh: true });
      step('directory', true, `Found your directory at Microsoft (${doc.issuer}).`);
    } catch (e) {
      step('directory', false, `${e.reason || e.message}. Check the Directory (tenant) ID, and that this server can reach login.microsoftonline.com.`);
      return { ok: false, checks };
    }
    try {
      const { keys } = await engine.loadKeys(issuer);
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
      const res = await engine.tokenRequest(issuer, { client_id: clientId, client_secret: clientSecret, grant_type: 'client_credentials', scope: 'https://graph.microsoft.com/.default' });
      if (res.status === 200 && res.json?.access_token) step('app', true, 'The Application (client) ID and the client secret work.');
      else step('app', false, `The app or its secret was refused: ${microsoftError(res.json)}.`);
    } catch (e) {
      step('app', false, `Could not reach Microsoft to check the app (${e.reason || e.message}).`);
    }
    return { ok: checks.every((c) => c.ok), checks };
  }

  return { discovery, keyFor, verifyIdToken, exchangeCode, authorizeUrl, test, issuerOf };
}

export const ssoCookie = (value, opts) => flowCookie(SSO_COOKIE, '/api/auth/microsoft', value, opts);

// ----- Which CORE account a Microsoft account signs in -----
// Only an account's Sign-in email (Users & Access → Edit) is matched, and only administrators set it
// (users.manage is theirs alone). It is compared only with the Microsoft account's sign-in name (its
// UPN: the upn / preferred_username claims), which the directory's administrators give out. Never the
// `email` claim (in many directories people or apps can set it, to any address), and never an
// employee record's work email (HR edits those): administrators can copy work emails over once, after
// a look, with "Fill sign-in emails from HR work emails" (planSignInEmails below).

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
  if (names.some((x) => x.trim() && !EMAIL_RE.test(x.trim()))) throw refuse('refused', 'The Microsoft sign-in name is not a plain (ASCII) email address');
  const lower = [...new Set(names.map((x) => asciiLower(x.trim())))];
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

// Admin panel → Microsoft sign-in → Fill sign-in emails from HR work emails (sso-accounts.js): the
// allowed domains are required, and "linked" is linked to a Microsoft account.
export const planSignInEmails = (db, s) => planFor(db, s, { linkedOf: (u) => Boolean(u.microsoft?.oid) });

// The sign-in name to show in the audit log for a Microsoft account.
export const claimLabel = (claims) => String((typeof claims?.preferred_username === 'string' && claims.preferred_username) || (typeof claims?.upn === 'string' && claims.upn) || claims?.oid || 'Microsoft account').slice(0, 64);

export { SSO_START_PATH, SSO_CALLBACK_PATH, GUID_RE, EMAIL_RE, asciiLower };
export { SsoRefusal, requestJson, createFlows, cleanDomains, siteOrigin, testAuthorityFrom, signInEmailOf, opensSomething };

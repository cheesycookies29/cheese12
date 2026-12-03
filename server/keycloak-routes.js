// Sign in with Keycloak (0.83): the routes. The protocol is in server/oidc.js (shared with the parked
// Sign in with Microsoft), Keycloak's checks and matching in server/keycloak.js.
//   GET  /api/auth/keycloak/start               → the realm's sign-in page (302)
//   GET  /api/auth/keycloak/callback            → into CORE, or the sign-in page with ?kc_error= (302)
//   GET  /api/security-settings/keycloak        → the settings, without the secret (administrators)
//   PUT  /api/security-settings/keycloak        → change them (audited; the secret is never logged)
//   POST /api/security-settings/keycloak/test   → Test the connection
//   GET  /api/security-settings/keycloak/sign-in-emails → Fill sign-in emails from HR work emails: the preview
//   POST /api/security-settings/keycloak/sign-in-emails → apply the rows an administrator ticked (audited)
//   POST /api/users/:id/keycloak/unlink         → forget an account's Keycloak user (audited; signed out)
import { HttpError, Redirect } from './util.js';
import { parseCookies } from './auth.js';
import { KC_MODES, KEYCLOAK_START_PATH, KEYCLOAK_CALLBACK_PATH } from '../shared/keycloak.js';
import { SsoRefusal, createFlows } from './oidc.js';
import { siteOrigin, signInEmailOf, planSignInEmails, applySignInEmails, opensSomething } from './sso-accounts.js';
import {
  createKeycloak, keycloakSettings, safeKeycloakSettings, validateKeycloakSettings, keycloakReady, keycloakCookie, KC_COOKIE,
  keycloakRedirectUri, matchKeycloakAccount, keycloakLabel,
} from './keycloak.js';

// allowHttpOrigin: the one plain-HTTP address an Issuer URL may have (the tests' fake Keycloak, or
// SSO_TEST_AUTHORITY in the browser checks); null everywhere else.
export function registerKeycloakRoutes(route, db, { audit, limits, secrets, sessions, startSession, allowHttpOrigin = null, refetchMs, now, request } = {}) {
  const kc = createKeycloak({ allowHttp: Boolean(allowHttpOrigin), ...(refetchMs !== undefined ? { refetchMs } : {}), ...(now ? { now } : {}), ...(request ? { request } : {}) });
  const flows = createFlows({ ...(now ? { now } : {}), label: 'Keycloak' });
  const settings = () => keycloakSettings(db);
  const ready = (s) => keycloakReady(s, allowHttpOrigin);
  const users = () => db.data.users;
  const adminOnly = (user) => {
    if (user?.role !== 'admin') throw new HttpError(403, 'Only administrators set up Keycloak sign-in.');
  };
  const back = (code, client) => ({ data: new Redirect(`/?kc_error=${encodeURIComponent(code)}`), headers: { 'Set-Cookie': keycloakCookie('', { secure: client.https, clear: true }) } });
  const failed = (err, client, claims = null) => {
    const label = claims ? keycloakLabel(claims) : 'Keycloak user';
    audit.record('auth.kc-failed', { entity: 'user', entityId: '', label, note: err.reason, actor: { name: `Keycloak sign-in (${label})`, ip: client.ip } });
  };

  // ----- Start: to Keycloak -----
  route('GET', KEYCLOAK_START_PATH, 'public', async ({ client, origin }) => {
    try {
      limits.hit('auth', client.ip, 'Too many sign-in attempts from this network.');
    } catch {
      return back('busy', client);
    }
    const s = settings();
    if (!ready(s)) return back('off', client);
    // Opened at another of the site's addresses: start again at the main one, where Keycloak comes back
    // to, so the sign-in cookie is there when it does.
    const site = siteOrigin(origin);
    if (site !== String(origin).replace(/\/+$/, '')) return { data: new Redirect(`${site}${KEYCLOAK_START_PATH}`), headers: {} };
    let flow;
    let url;
    try {
      // The realm's endpoints first (cached), so a realm that cannot be reached holds no place.
      await kc.discovery(s.issuer);
      flow = flows.start(client.ip);
      url = await kc.authorizeUrl(s.issuer, {
        client_id: s.clientId, response_type: 'code', redirect_uri: keycloakRedirectUri(origin), response_mode: 'query',
        scope: 'openid email profile', state: flow.state, nonce: flow.nonce, code_challenge: flow.challenge, code_challenge_method: 'S256',
      });
    } catch (err) {
      if (!(err instanceof SsoRefusal)) throw err;
      if (err.code !== 'busy') failed(err, client);
      return back(err.code, client);
    }
    return { data: new Redirect(url), headers: { 'Set-Cookie': keycloakCookie(flow.binding, { secure: client.https }) } };
  });

  // ----- Callback: from Keycloak, into CORE -----
  route('GET', KEYCLOAK_CALLBACK_PATH, 'public', async ({ query, client, origin, headers, token }) => {
    let claims = null;
    try {
      try {
        limits.hit('auth', client.ip, 'Too many sign-in attempts from this network.');
        limits.check('signin-fail', client.ip, 'Too many failed sign-ins from this network.');
      } catch {
        throw new SsoRefusal('busy', 'Too many sign-in attempts from this network address');
      }
      const s = settings();
      if (!ready(s)) throw new SsoRefusal('off', 'Keycloak sign-in is turned off');
      const flow = flows.take(query.state, parseCookies(headers.cookie || '')[KC_COOKIE]);
      // The answer names the realm that sent it (RFC 9207): it must be ours.
      if (query.iss !== undefined && query.iss !== s.issuer) throw new SsoRefusal('failed', 'The sign-in answer came from another issuer (iss)');
      if (query.error) {
        const what = String(query.error).replace(/[^a-z_]/gi, '').slice(0, 40);
        throw new SsoRefusal(what === 'access_denied' ? 'cancelled' : 'failed', `Keycloak answered "${what}"`);
      }
      if (typeof query.code !== 'string' || !query.code || query.code.length > 4096) throw new SsoRefusal('failed', 'Keycloak sent no sign-in code');
      const clientSecret = secrets.open(s.clientSecret);
      if (!clientSecret) throw new SsoRefusal('failed', 'The client secret cannot be read on this server (enter it again in Sign-in & security)');
      const idToken = await kc.exchangeCode({ issuer: s.issuer, clientId: s.clientId, clientSecret, code: query.code, verifier: flow.verifier, redirectUri: keycloakRedirectUri(origin) });
      claims = await kc.verifyIdToken(idToken, { issuer: s.issuer, clientId: s.clientId, nonce: flow.nonce });
      const { user, linked } = matchKeycloakAccount(db, claims, s);
      // Said to the browser only as "refused", as every refusal about the account is.
      if (!user.active) throw new SsoRefusal('refused', `${user.username} is disabled`);
      if (!opensSomething(db, user)) throw new SsoRefusal('refused', `${user.username}'s account type opens no module that is on`);
      // The Keycloak email, shown in Users & Access (only a verified one).
      const email = claims.email_verified === true && typeof claims.email === 'string' ? claims.email.trim().toLowerCase().slice(0, 254) || null : null;
      if (linked) {
        user.keycloak = { iss: claims.iss, sub: claims.sub, linkedAt: new Date().toISOString(), email };
        audit.record('auth.kc-linked', { entity: 'user', entityId: user.id, label: user.username, note: `Linked to the Keycloak user ${email || claims.sub} on its first Keycloak sign-in`, actor: { user, ip: client.ip } });
      } else if (email && user.keycloak.email !== email) user.keycloak.email = email;
      // A fresh session, exactly as after a password: the one this browser had (if any) ends.
      if (token) sessions.destroy(token);
      audit.record('auth.login', { entity: 'user', entityId: user.id, label: user.username, note: 'Signed in with Keycloak', actor: { user, ip: client.ip } });
      const { headers: out } = startSession(user, client);
      return { data: new Redirect('/'), headers: { 'Set-Cookie': [out['Set-Cookie'], keycloakCookie('', { secure: client.https, clear: true })] } };
    } catch (err) {
      if (!(err instanceof SsoRefusal)) throw err;
      if (!['busy', 'cancelled', 'off'].includes(err.code)) limits.add('signin-fail', client.ip);
      if (err.code !== 'busy') failed(err, client, claims);
      return back(err.code, client);
    }
  });

  // ----- Settings (Administrators) -----
  const linkedHere = (u, s) => Boolean(u.keycloak?.sub) && u.keycloak.iss === s.issuer;
  const plan = (s) => planSignInEmails(db, s, { anyDomain: true, linkedOf: (u) => Boolean(u.keycloak?.sub) });
  const view = (origin) => {
    const s = settings();
    return {
      ...safeKeycloakSettings(s),
      secret: s.clientSecret ? { set: true, hint: s.secretHint || '', setAt: s.secretSetAt || null, readable: Boolean(secrets.open(s.clientSecret)) } : { set: false },
      redirectUri: keycloakRedirectUri(origin), ready: ready(s), modes: KC_MODES,
      accounts: { linked: users().filter((u) => linkedHere(u, s)).length, noEmail: users().filter((u) => u.active && !signInEmailOf(u)).length, fillable: plan(s).rows.length },
    };
  };
  route('GET', '/api/security-settings/keycloak', 'users.manage', ({ user, origin }) => {
    adminOnly(user);
    return view(origin);
  });
  route('PUT', '/api/security-settings/keycloak', 'users.manage', ({ user, body, origin }) => {
    adminOnly(user);
    const before = settings();
    const next = validateKeycloakSettings(body, before, { secrets, allowHttpOrigin });
    db.data.settings.keycloak = next;
    db.save();
    const changes = [];
    const show = (k, v) => (k === 'mode' ? KC_MODES[v] : Array.isArray(v) ? v.join(', ') : v) || '(empty)';
    for (const k of ['mode', 'issuer', 'clientId', 'domains', 'buttonText']) {
      if (JSON.stringify(before[k] ?? '') !== JSON.stringify(next[k] ?? '')) changes.push({ field: k, from: show(k, before[k]), to: show(k, next[k]) });
    }
    // The secret: only that it changed, never any of it.
    if (before.clientSecret !== next.clientSecret) changes.push({ field: 'clientSecret', from: before.clientSecret ? 'set' : 'not set', to: 'replaced' });
    if (changes.length) audit.record('settings.keycloak', { entity: 'settings', label: 'Keycloak sign-in', changes });
    return view(origin);
  });
  route('POST', '/api/security-settings/keycloak/test', 'users.manage', async ({ user, body, origin }) => {
    adminOnly(user);
    limits.hit('sensitive', user.id, 'Too many tests.');
    const s = settings();
    // The values on the screen, saved or not; the secret typed there, or the one saved.
    let draft;
    try {
      draft = validateKeycloakSettings({ issuer: body?.issuer ?? s.issuer, clientId: body?.clientId ?? s.clientId, ...(body?.clientSecret ? { clientSecret: body.clientSecret } : {}), mode: 'off' }, s, { secrets, allowHttpOrigin });
    } catch (err) {
      return { ok: false, checks: [{ name: 'settings', ok: false, message: err.message }] };
    }
    if (!draft.issuer) return { ok: false, checks: [{ name: 'settings', ok: false, message: 'Fill in the Issuer URL first.' }] };
    const result = await kc.test({ issuer: draft.issuer, clientId: draft.clientId, clientSecret: secrets.open(draft.clientSecret), redirectUri: keycloakRedirectUri(origin) });
    audit.record('settings.keycloak-test', { entity: 'settings', label: 'Keycloak sign-in', note: result.ok ? 'Connection test passed' : `Connection test failed: ${result.checks.find((c) => !c.ok)?.message || ''}`.slice(0, 300) });
    return result;
  });

  // ----- Fill sign-in emails from HR work emails (administrators) -----
  // The preview lists each account that would get its employee record's work email as its Sign-in
  // email (in an allowed domain, when there are any), and those left as they are, with why. Applying
  // takes the rows the administrator ticked and sets only those still exactly as proposed now.
  route('GET', '/api/security-settings/keycloak/sign-in-emails', 'users.manage', ({ user }) => {
    adminOnly(user);
    return plan(settings());
  });
  route('POST', '/api/security-settings/keycloak/sign-in-emails', 'users.manage', ({ user, body }) => {
    adminOnly(user);
    const done = applySignInEmails({ db, audit, plan: plan(settings()), picked: Array.isArray(body?.accounts) ? body.accounts : null, by: user, linkedNote: 'The account stays linked to its Keycloak user' });
    return { ...done, ...plan(settings()) };
  });

  // ----- Users & Access: unlink -----
  route('POST', '/api/users/:id/keycloak/unlink', 'users.manage', ({ params, token }) => {
    const user = users().find((u) => u.id === params.id);
    if (!user) throw new HttpError(404, 'User not found.');
    if (!user.keycloak) throw new HttpError(400, `${user.name} is not linked to a Keycloak user.`);
    const was = user.keycloak.email || 'a Keycloak user';
    delete user.keycloak;
    // Whoever was signed in through that link signs in again (an administrator unlinking their own
    // account stays signed in here).
    sessions.destroyForUser(user.id, token);
    db.save();
    audit.record('user.keycloak-unlink', { entity: 'user', entityId: user.id, label: `${user.name} (${user.username})`, note: `Unlinked from ${was}` });
    return { ok: true };
  });

  return { kc, flows };
}

// Sign in with Microsoft (0.83): the routes. The protocol and the checks are in server/sso.js.
//   GET  /api/auth/microsoft/start               → Microsoft's sign-in page (302)
//   GET  /api/auth/microsoft/callback            → into CORE, or the sign-in page with ?sso_error= (302)
//   GET  /api/security-settings/microsoft        → the settings, without the secret (administrators)
//   PUT  /api/security-settings/microsoft        → change them (audited; the secret is never logged)
//   POST /api/security-settings/microsoft/test   → Test the connection
//   GET  /api/security-settings/microsoft/sign-in-emails → Fill sign-in emails from HR work emails: the preview
//   POST /api/security-settings/microsoft/sign-in-emails → apply the rows an administrator confirmed (audited)
//   POST /api/users/:id/microsoft/unlink         → forget an account's Microsoft account (audited)
import { HttpError, Redirect } from './util.js';
import { parseCookies, SESSION_COOKIE } from './auth.js';
import { SSO_MODES, SSO_START_PATH } from '../shared/sso.js';
import {
  createOidc, createFlows, ssoSettings, safeSsoSettings, validateSsoSettings, ssoReady, ssoCookie, SSO_COOKIE,
  redirectUriFor, siteOrigin, matchAccount, signInEmailOf, planSignInEmails, opensSomething, claimLabel, SsoRefusal,
} from './sso.js';

export function registerSsoRoutes(route, db, { audit, limits, secrets, sessions, startSession, authority, allowHttp = false, refetchMs, now } = {}) {
  const oidc = createOidc({ ...(authority ? { authority } : {}), allowHttp, ...(refetchMs !== undefined ? { refetchMs } : {}), ...(now ? { now } : {}) });
  const flows = createFlows(now ? { now } : {});
  const settings = () => ssoSettings(db);
  const users = () => db.data.users;
  const adminOnly = (user) => {
    if (user?.role !== 'admin') throw new HttpError(403, 'Only administrators set up Microsoft sign-in.');
  };
  const back = (code, client) => ({ data: new Redirect(`/?sso_error=${encodeURIComponent(code)}`), headers: { 'Set-Cookie': ssoCookie('', { secure: client.https, clear: true }) } });

  // ----- Start: to Microsoft -----
  route('GET', SSO_START_PATH, 'public', ({ client, origin }) => {
    try {
      limits.hit('auth', client.ip, 'Too many sign-in attempts from this network.');
    } catch {
      return back('busy', client);
    }
    const s = settings();
    if (!ssoReady(s)) return back('off', client);
    // Opened at another of the site's addresses: start again at the main one, where Microsoft comes back
    // to, so the sign-in cookie is there when it does.
    const site = siteOrigin(origin);
    if (site !== String(origin).replace(/\/+$/, '')) return { data: new Redirect(`${site}${SSO_START_PATH}`), headers: {} };
    let flow;
    try {
      flow = flows.start(client.ip);
    } catch (err) {
      if (err instanceof SsoRefusal) return back(err.code, client);
      throw err;
    }
    const url = oidc.authorizeUrl(s.tenantId, {
      client_id: s.clientId, response_type: 'code', redirect_uri: redirectUriFor(origin), response_mode: 'query',
      scope: 'openid profile', state: flow.state, nonce: flow.nonce,
      code_challenge: flow.challenge, code_challenge_method: 'S256', prompt: 'select_account',
    });
    return { data: new Redirect(url), headers: { 'Set-Cookie': ssoCookie(flow.binding, { secure: client.https }) } };
  });

  // ----- Callback: from Microsoft, into CORE -----
  route('GET', '/api/auth/microsoft/callback', 'public', async ({ query, client, origin, headers, token }) => {
    let claims = null;
    try {
      try {
        limits.hit('auth', client.ip, 'Too many sign-in attempts from this network.');
        limits.check('signin-fail', client.ip, 'Too many failed sign-ins from this network.');
      } catch {
        throw new SsoRefusal('busy', 'Too many sign-in attempts from this network address');
      }
      const s = settings();
      if (!ssoReady(s)) throw new SsoRefusal('off', 'Microsoft sign-in is turned off');
      const flow = flows.take(query.state, parseCookies(headers.cookie || '')[SSO_COOKIE]);
      if (query.error) {
        const what = String(query.error).replace(/[^a-z_]/gi, '').slice(0, 40);
        const aadsts = String(query.error_description || '').match(/AADSTS\d+/)?.[0];
        throw new SsoRefusal(what === 'access_denied' ? 'cancelled' : 'failed', `Microsoft answered "${what}"${aadsts ? ` (${aadsts})` : ''}`);
      }
      if (typeof query.code !== 'string' || !query.code || query.code.length > 4096) throw new SsoRefusal('failed', 'Microsoft sent no sign-in code');
      const clientSecret = secrets.open(s.clientSecret);
      if (!clientSecret) throw new SsoRefusal('failed', 'The client secret cannot be read on this server (enter it again in Sign-in & security)');
      const idToken = await oidc.exchangeCode({ tenant: s.tenantId, clientId: s.clientId, clientSecret, code: query.code, verifier: flow.verifier, redirectUri: redirectUriFor(origin) });
      claims = await oidc.verifyIdToken(idToken, { tenant: s.tenantId, clientId: s.clientId, nonce: flow.nonce });
      const { user, linked } = matchAccount(db, claims, s);
      // Said to the browser only as "refused", as every refusal about the account is.
      if (!user.active) throw new SsoRefusal('refused', `${user.username} is disabled`);
      if (!opensSomething(db, user)) throw new SsoRefusal('refused', `${user.username}'s account type opens no module that is on`);
      // The Microsoft sign-in name (UPN), shown in Users & Access; never the email claim.
      const email = String((typeof claims.preferred_username === 'string' && claims.preferred_username) || (typeof claims.upn === 'string' && claims.upn) || '').toLowerCase().slice(0, 254) || null;
      if (linked) {
        user.microsoft = { oid: claims.oid, tid: claims.tid, linkedAt: new Date().toISOString(), email };
        audit.record('auth.sso-linked', { entity: 'user', entityId: user.id, label: user.username, note: `Linked to the Microsoft account ${email || claims.oid} on its first Microsoft sign-in`, actor: { user, ip: client.ip } });
      } else if (email && user.microsoft.email !== email) user.microsoft.email = email;
      // A fresh session, exactly as after a password: the one this browser had (if any) ends.
      if (token) sessions.destroy(token);
      audit.record('auth.login', { entity: 'user', entityId: user.id, label: user.username, note: 'Signed in with Microsoft', actor: { user, ip: client.ip } });
      const { headers: out } = startSession(user, client);
      return { data: new Redirect('/'), headers: { 'Set-Cookie': [out['Set-Cookie'], ssoCookie('', { secure: client.https, clear: true })] } };
    } catch (err) {
      if (!(err instanceof SsoRefusal)) throw err;
      if (!['busy', 'cancelled', 'off'].includes(err.code)) limits.add('signin-fail', client.ip);
      if (err.code !== 'busy') {
        const label = claims ? claimLabel(claims) : 'Microsoft account';
        audit.record('auth.sso-failed', { entity: 'user', entityId: '', label, note: err.reason, actor: { name: `Microsoft sign-in (${label})`, ip: client.ip } });
      }
      return back(err.code, client);
    }
  });

  // ----- Settings (Administrators) -----
  const view = (origin) => {
    const s = settings();
    const linked = users().filter((u) => u.microsoft?.oid && u.microsoft.tid === s.tenantId).length;
    return {
      ...safeSsoSettings(s),
      secret: s.clientSecret ? { set: true, hint: s.secretHint || '', setAt: s.secretSetAt || null, readable: Boolean(secrets.open(s.clientSecret)) } : { set: false },
      redirectUri: redirectUriFor(origin), ready: ssoReady(s), modes: SSO_MODES,
      accounts: { linked, noEmail: users().filter((u) => u.active && !signInEmailOf(u)).length, fillable: planSignInEmails(db, s).rows.length },
    };
  };
  route('GET', '/api/security-settings/microsoft', 'users.manage', ({ user, origin }) => {
    adminOnly(user);
    return view(origin);
  });
  route('PUT', '/api/security-settings/microsoft', 'users.manage', ({ user, body, origin }) => {
    adminOnly(user);
    const before = settings();
    const next = validateSsoSettings(body, before, { secrets });
    db.data.settings.microsoft = next;
    db.save();
    const changes = [];
    const show = (k, v) => (k === 'mode' ? SSO_MODES[v] : Array.isArray(v) ? v.join(', ') : v) || '(empty)';
    for (const k of ['mode', 'tenantId', 'clientId', 'domains']) {
      if (JSON.stringify(before[k] ?? '') !== JSON.stringify(next[k] ?? '')) changes.push({ field: k, from: show(k, before[k]), to: show(k, next[k]) });
    }
    // The secret: only that it changed, never any of it.
    if (before.clientSecret !== next.clientSecret) changes.push({ field: 'clientSecret', from: before.clientSecret ? 'set' : 'not set', to: 'replaced' });
    if (changes.length) audit.record('settings.microsoft', { entity: 'settings', label: 'Microsoft sign-in', changes });
    return view(origin);
  });
  route('POST', '/api/security-settings/microsoft/test', 'users.manage', async ({ user, body }) => {
    adminOnly(user);
    limits.hit('sensitive', user.id, 'Too many tests.');
    const s = settings();
    // The values on the screen, saved or not; the secret typed there, or the one saved.
    let draft;
    try {
      draft = validateSsoSettings({ tenantId: body.tenantId ?? s.tenantId, clientId: body.clientId ?? s.clientId, ...(body.clientSecret ? { clientSecret: body.clientSecret } : {}), mode: 'off' }, s, { secrets });
    } catch (err) {
      return { ok: false, checks: [{ name: 'settings', ok: false, message: err.message }] };
    }
    if (!draft.tenantId) return { ok: false, checks: [{ name: 'settings', ok: false, message: 'Fill in the Directory (tenant) ID first.' }] };
    const result = await oidc.test({ tenantId: draft.tenantId, clientId: draft.clientId, clientSecret: secrets.open(draft.clientSecret) });
    audit.record('settings.microsoft-test', { entity: 'settings', label: 'Microsoft sign-in', note: result.ok ? 'Connection test passed' : `Connection test failed: ${result.checks.find((c) => !c.ok)?.message || ''}`.slice(0, 300) });
    return result;
  });

  // ----- Fill sign-in emails from HR work emails (administrators) -----
  // The preview lists each account that would get its employee record's work email as its Sign-in
  // email, and those left as they are, with why. Applying takes the rows the administrator ticked, as
  // { id, email } pairs, and sets only those still exactly as proposed now (HR may have changed a work
  // email since): one audit entry per account.
  route('GET', '/api/security-settings/microsoft/sign-in-emails', 'users.manage', ({ user }) => {
    adminOnly(user);
    return planSignInEmails(db, settings());
  });
  route('POST', '/api/security-settings/microsoft/sign-in-emails', 'users.manage', ({ user, body }) => {
    adminOnly(user);
    const picked = Array.isArray(body?.accounts) ? body.accounts : null;
    if (!picked || !picked.length) throw new HttpError(400, 'Tick the accounts whose sign-in email to fill in.');
    if (picked.length > 5000) throw new HttpError(400, 'Too many accounts at once.');
    const plan = new Map(planSignInEmails(db, settings()).rows.map((r) => [r.id, r]));
    const applied = [];
    const notApplied = [];
    const seen = new Set();
    for (const p of picked) {
      const id = typeof p?.id === 'string' ? p.id : '';
      const email = typeof p?.email === 'string' ? p.email.trim().toLowerCase() : '';
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const row = plan.get(id);
      const target = users().find((u) => u.id === id);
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
        note: `Sign-in email filled in from the HR work email on the employee record, confirmed by ${user.name}${r.linked ? '. The account stays linked to its Microsoft account' : ''}`,
      });
    }
    return { applied: applied.length, notApplied, ...planSignInEmails(db, settings()) };
  });

  // ----- Users & Access: unlink -----
  route('POST', '/api/users/:id/microsoft/unlink', 'users.manage', ({ params, token }) => {
    const user = users().find((u) => u.id === params.id);
    if (!user) throw new HttpError(404, 'User not found.');
    if (!user.microsoft) throw new HttpError(400, `${user.name} is not linked to a Microsoft account.`);
    const was = user.microsoft.email || 'a Microsoft account';
    delete user.microsoft;
    // Whoever was signed in through that link signs in again (an administrator unlinking their own
    // account stays signed in here).
    sessions.destroyForUser(user.id, token);
    db.save();
    audit.record('user.microsoft-unlink', { entity: 'user', entityId: user.id, label: `${user.name} (${user.username})`, note: `Unlinked from ${was}` });
    return { ok: true };
  });

  return {
    oidc,
    flows,
  };
}

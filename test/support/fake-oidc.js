// A fake OpenID Connect provider on this computer, for the tests, the browser checks and the guide
// screenshots of single sign-on (0.83). Nothing reaches a real provider.
//   newSigningKey(alg)   an RS256 (RSA 2048) or ES256 (P-256) key with its public JWK
//   signJwt(claims, header, key)  a JWS as the provider would sign it
//   startFakeKeycloak()  a Keycloak realm: discovery at /realms/<realm>/.well-known/openid-configuration,
//                        its keys (/protocol/openid-connect/certs, with an encryption key CORE must skip),
//                        the sign-in page (/auth: one link per account, no script), the token endpoint
//                        (/token: client_secret_post or Basic, PKCE S256, Keycloak's error answers), and
//                        ID tokens as Keycloak writes them (typ "ID", azp, sub, email, email_verified).
// test/support/fake-microsoft.js uses the same keys and signing for its fake Microsoft Entra ID.
import http from 'node:http';
import { generateKeyPairSync, createHash, randomBytes, randomUUID, sign } from 'node:crypto';

const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

export function newSigningKey(alg = 'RS256') {
  const { privateKey, publicKey } = alg === 'ES256' ? generateKeyPairSync('ec', { namedCurve: 'P-256' }) : generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { alg, kid: randomBytes(8).toString('hex'), privateKey, jwk: { ...publicKey.export({ format: 'jwk' }), use: 'sig', alg } };
}

// header.alg may say something else than the key (to test that CORE pins the key's algorithm).
export function signJwt(claims, header = {}, key) {
  const h = b64({ alg: key.alg, typ: 'JWT', kid: key.kid, ...header });
  const p = b64(claims);
  const data = Buffer.from(`${h}.${p}`);
  const sig = key.alg === 'ES256' ? sign('sha256', data, { key: key.privateKey, dsaEncoding: 'ieee-p1363' }) : sign('RSA-SHA256', data, key.privateKey);
  return `${h}.${p}.${sig.toString('base64url')}`;
}

const json = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
};
const readForm = (req) => new Promise((resolve) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => resolve(Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString('utf8')))));
});

// accounts: { id: { sub, email, emailVerified = true, name, username, extra } }. host: the name CORE uses
// for it ("localhost" makes it another site than CORE at 127.0.0.1, for the browser checks).
// redirectUris: when given, the only redirect URIs the client may use (as Keycloak's Valid redirect URIs).
export async function startFakeKeycloak({ realm = 'lancaster', clientId = 'core-erp', secret = randomBytes(16).toString('hex'), port = 0, host = '127.0.0.1', accounts = {}, alg = 'RS256', redirectUris = null } = {}) {
  let key = newSigningKey(alg);
  let published = [key];
  // An RSA-OAEP encryption key, as every Keycloak realm publishes: never used to check a signature.
  const encKey = { ...newSigningKey('RS256').jwk, use: 'enc', alg: 'RSA-OAEP', kid: randomBytes(8).toString('hex') };
  const codes = new Map(); // code → { account, nonce, challenge, method, redirectUri, clientId }
  const fake = {
    realm, clientId, secret, accounts, base: '', origin: '', codes, redirectUris,
    // Changes to the next ID token only: (claims, header) → { claims, header, key }.
    tamper: null,
    // Every call CORE made: [method, path] (never the bodies).
    calls: [],
    // Changes to the discovery document (doc) → doc, while set.
    discoveryTamper: null,
    // The signing key is replaced (RS256 or ES256); the old one is no longer published.
    rotate(nextAlg = key.alg) {
      key = newSigningKey(nextAlg);
      published = [key];
    },
    // A token signed with a key that is published nowhere.
    strangerKey: newSigningKey('RS256'),
    get key() {
      return key;
    },
    get kid() {
      return key.kid;
    },
    issuer: () => `${fake.base}/realms/${realm}`,
    sign: (claims, header = {}, withKey = key) => signJwt(claims, header, withKey),
    // The claims of an ID token for an account, as Keycloak writes them.
    claimsFor(account, nonce) {
      const a = accounts[account];
      const t = Math.floor(Date.now() / 1000);
      return {
        exp: t + 300, iat: t, auth_time: t, jti: randomUUID(), iss: fake.issuer(), aud: clientId, sub: a.sub, typ: 'ID', azp: clientId, nonce,
        sid: randomUUID(), at_hash: randomBytes(16).toString('base64url'), acr: '1',
        ...(a.email !== undefined ? { email: a.email, email_verified: a.emailVerified ?? true } : {}),
        name: a.name, preferred_username: a.username || account, ...(a.extra || {}),
      };
    },
    // What Keycloak does when the person signs in as `account`: the address CORE's callback is called
    // with. `authorizeUrl` is where CORE sent the browser.
    authorize(authorizeUrl, account, { error = null, iss = fake.issuer() } = {}) {
      const q = new URL(authorizeUrl).searchParams;
      const back = new URL(q.get('redirect_uri'));
      back.searchParams.set('state', q.get('state'));
      if (iss) back.searchParams.set('iss', iss);
      if (error) {
        back.searchParams.set('error', error);
        return back.toString();
      }
      const code = `${randomUUID()}.${randomUUID()}`;
      codes.set(code, { account, nonce: q.get('nonce'), challenge: q.get('code_challenge'), method: q.get('code_challenge_method'), redirectUri: q.get('redirect_uri'), clientId: q.get('client_id') });
      back.searchParams.set('session_state', randomUUID());
      back.searchParams.set('code', code);
      return back.toString();
    },
  };
  const kcError = (res, status, error, description) => json(res, status, { error, error_description: description });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, fake.base);
    fake.calls.push([req.method, url.pathname]);
    const prefix = `/realms/${realm}`;
    if (!url.pathname.startsWith(`${prefix}/`)) return kcError(res, 404, 'Realm does not exist', null);
    const rest = url.pathname.slice(prefix.length + 1);
    const oidc = `${fake.issuer()}/protocol/openid-connect`;
    if (req.method === 'GET' && rest === '.well-known/openid-configuration') {
      const doc = {
        issuer: fake.issuer(), authorization_endpoint: `${oidc}/auth`, token_endpoint: `${oidc}/token`, jwks_uri: `${oidc}/certs`,
        userinfo_endpoint: `${oidc}/userinfo`, end_session_endpoint: `${oidc}/logout`,
        response_types_supported: ['code', 'id_token', 'code id_token'], response_modes_supported: ['query', 'fragment', 'form_post'],
        id_token_signing_alg_values_supported: ['PS384', 'ES384', 'RS384', 'HS256', 'HS512', 'ES256', 'RS256', 'HS384', 'ES512', 'PS256', 'PS512', 'RS512'],
        code_challenge_methods_supported: ['plain', 'S256'], authorization_response_iss_parameter_supported: true,
        scopes_supported: ['openid', 'email', 'profile'], token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
      };
      return json(res, 200, fake.discoveryTamper ? fake.discoveryTamper(doc) : doc);
    }
    if (req.method === 'GET' && rest === 'protocol/openid-connect/certs') return json(res, 200, { keys: [...published.map((k) => ({ ...k.jwk, kid: k.kid })), encKey] });
    // The sign-in page, for a browser: one link per account (no script).
    if (req.method === 'GET' && rest === 'protocol/openid-connect/auth') {
      if (url.searchParams.get('client_id') !== clientId) return kcError(res, 400, 'invalid_request', 'Client not found.');
      if (fake.redirectUris && !fake.redirectUris.includes(url.searchParams.get('redirect_uri'))) return kcError(res, 400, 'invalid_request', 'Invalid parameter: redirect_uri');
      const pick = url.searchParams.get('login_as');
      if (pick && accounts[pick]) {
        res.writeHead(302, { Location: fake.authorize(url.toString(), pick) });
        return res.end();
      }
      const links = Object.entries(accounts).map(([id, a]) => {
        const go = new URL(url);
        go.searchParams.set('login_as', id);
        return `<li><a id="pick-${id}" href="${go.pathname}${go.search.replace(/&/g, '&amp;')}">${a.name} &lt;${a.email || id}&gt;</a></li>`;
      }).join('');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(`<!doctype html><title>Fake Keycloak: sign in to ${realm}</title><h1>Sign in to ${realm}</h1><ul>${links}</ul>`);
    }
    if (req.method === 'POST' && rest === 'protocol/openid-connect/token') {
      const f = await readForm(req);
      // Client authentication: client_secret_basic or client_secret_post.
      let id = f.client_id;
      let pw = f.client_secret;
      const basic = /^Basic (.+)$/.exec(req.headers.authorization || '');
      if (basic) [id, pw] = Buffer.from(basic[1], 'base64').toString('utf8').split(':').map(decodeURIComponent);
      if (id !== clientId || pw !== fake.secret) return kcError(res, 401, 'unauthorized_client', 'Invalid client or Invalid client credentials');
      if (f.grant_type !== 'authorization_code') return kcError(res, 400, 'unsupported_grant_type', 'Unsupported grant_type');
      const c = codes.get(f.code);
      codes.delete(f.code);
      if (!c) return kcError(res, 400, 'invalid_grant', 'Code not valid');
      if (c.redirectUri !== f.redirect_uri) return kcError(res, 400, 'invalid_grant', 'Incorrect redirect_uri');
      if (c.method !== 'S256' || createHash('sha256').update(String(f.code_verifier || '')).digest('base64url') !== c.challenge) return kcError(res, 400, 'invalid_grant', 'PKCE verification failed: Invalid code verifier');
      let claims = fake.claimsFor(c.account, c.nonce);
      let header = {};
      let withKey = key;
      if (fake.tamper) {
        const t = fake.tamper(claims, header) || {};
        claims = t.claims || claims;
        header = t.header || header;
        withKey = t.key || withKey;
        fake.tamper = null;
      }
      return json(res, 200, { access_token: randomBytes(24).toString('base64url'), expires_in: 300, refresh_expires_in: 1800, refresh_token: randomBytes(24).toString('base64url'), token_type: 'Bearer', id_token: fake.sign(claims, header, withKey), 'not-before-policy': 0, session_state: randomUUID(), scope: 'openid email profile' });
    }
    return kcError(res, 404, 'not_found', null);
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  fake.base = `http://${host}:${server.address().port}`;
  fake.origin = fake.base;
  fake.close = () => new Promise((resolve) => server.close(resolve));
  return fake;
}

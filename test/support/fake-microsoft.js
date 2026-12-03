// A fake Microsoft Entra ID (OpenID Connect provider) on this computer, for the tests, the browser
// checks and the guide screenshots of Sign in with Microsoft (0.83). Nothing reaches Microsoft.
// It serves what CORE uses (discovery, signing keys, the authorize page, the token endpoint) and signs
// ID tokens with an RSA key made here. host: the name CORE uses for it ("localhost" makes it another
// site than CORE at 127.0.0.1, as Microsoft is, for the browser checks). Tests can rotate the key, and change the next token (tamper).
import http from 'node:http';
import { generateKeyPairSync, createHash, randomBytes, randomUUID, sign } from 'node:crypto';

const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
const newKey = () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { kid: randomBytes(8).toString('hex'), privateKey, jwk: { ...publicKey.export({ format: 'jwk' }), use: 'sig', alg: 'RS256' } };
};

export async function startFakeMicrosoft({ tenant = randomUUID(), clientId = randomUUID(), secret = `fake~${randomBytes(18).toString('base64url')}`, port = 0, host = '127.0.0.1', accounts = {} } = {}) {
  let key = newKey();
  let published = [key];
  const codes = new Map(); // code → { account, nonce, challenge, redirectUri, clientId }
  const fake = {
    tenant, clientId, secret, accounts, base: '', codes,
    // Changes to the next ID token only: (claims, header) → { claims, header, key }.
    tamper: null,
    // Every call CORE made: [method, path] (never the bodies).
    calls: [],
    // The signing key is replaced; the old one is no longer published.
    rotate() {
      key = newKey();
      published = [key];
    },
    // A token signed with a key that is published nowhere.
    strangerKey: newKey(),
    get kid() {
      return key.kid;
    },
    issuer: () => `${fake.base}/${tenant}/v2.0`,
    sign(claims, header = {}, withKey = key) {
      const h = b64({ alg: 'RS256', typ: 'JWT', kid: withKey.kid, ...header });
      const p = b64(claims);
      return `${h}.${p}.${sign('RSA-SHA256', Buffer.from(`${h}.${p}`), withKey.privateKey).toString('base64url')}`;
    },
    // The claims of an ID token for an account, as Microsoft writes them.
    claimsFor(account, nonce) {
      const a = accounts[account];
      const t = Math.floor(Date.now() / 1000);
      return {
        aud: clientId, iss: fake.issuer(), iat: t, nbf: t, exp: t + 3600, tid: tenant, ver: '2.0',
        oid: a.oid, sub: createHash('sha256').update(a.oid).digest('base64url'), name: a.name,
        preferred_username: a.upn, ...(a.email ? { email: a.email } : {}), ...(a.extra || {}), nonce,
      };
    },
    // What Microsoft does when the person picks `account` on the sign-in page: the address CORE's
    // callback is called with. `authorizeUrl` is where CORE sent the browser.
    authorize(authorizeUrl, account, { error = null } = {}) {
      const u = new URL(authorizeUrl);
      const q = u.searchParams;
      const back = new URL(q.get('redirect_uri'));
      back.searchParams.set('state', q.get('state'));
      if (error) {
        back.searchParams.set('error', error);
        back.searchParams.set('error_description', 'AADSTS65004: User declined to consent to access the app.');
        return back.toString();
      }
      const code = randomBytes(24).toString('base64url');
      codes.set(code, { account, nonce: q.get('nonce'), challenge: q.get('code_challenge'), method: q.get('code_challenge_method'), redirectUri: q.get('redirect_uri'), clientId: q.get('client_id') });
      back.searchParams.set('code', code);
      return back.toString();
    },
  };

  const json = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  const aadError = (res, error, code) => json(res, 400, { error, error_description: `AADSTS${code}: refused by the fake Microsoft.`, error_codes: [code] });
  const readForm = (req) => new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString('utf8')))));
  });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, fake.base);
    fake.calls.push([req.method, url.pathname]);
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts[0] !== tenant) return aadError(res, 'invalid_tenant', 90002);
    const rest = parts.slice(1).join('/');
    if (req.method === 'GET' && rest === 'v2.0/.well-known/openid-configuration') {
      return json(res, 200, {
        issuer: fake.issuer(), authorization_endpoint: `${fake.base}/${tenant}/oauth2/v2.0/authorize`, token_endpoint: `${fake.base}/${tenant}/oauth2/v2.0/token`,
        jwks_uri: `${fake.base}/${tenant}/discovery/v2.0/keys`, response_modes_supported: ['query', 'fragment', 'form_post'], id_token_signing_alg_values_supported: ['RS256'],
      });
    }
    if (req.method === 'GET' && rest === 'discovery/v2.0/keys') return json(res, 200, { keys: published.map((k) => ({ ...k.jwk, kid: k.kid })) });
    // The sign-in page, for a browser: one button per account (no script: a plain link each).
    if (req.method === 'GET' && rest === 'oauth2/v2.0/authorize') {
      if (url.searchParams.get('client_id') !== clientId) return aadError(res, 'unauthorized_client', 700016);
      const pick = url.searchParams.get('login_as');
      if (pick && accounts[pick]) {
        res.writeHead(302, { Location: fake.authorize(url.toString(), pick) });
        return res.end();
      }
      const links = Object.entries(accounts).map(([id, a]) => {
        const go = new URL(url);
        go.searchParams.set('login_as', id);
        return `<li><a id="pick-${id}" href="${go.pathname}${go.search.replace(/&/g, '&amp;')}">${a.name} &lt;${a.upn}&gt;</a></li>`;
      }).join('');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(`<!doctype html><title>Fake Microsoft: pick an account</title><h1>Pick an account</h1><ul>${links}</ul>`);
    }
    if (req.method === 'POST' && rest === 'oauth2/v2.0/token') {
      const f = await readForm(req);
      if (f.client_id !== clientId) return aadError(res, 'unauthorized_client', 700016);
      if (f.client_secret !== fake.secret) return aadError(res, 'invalid_client', 7000215);
      if (f.grant_type === 'client_credentials') return json(res, 200, { token_type: 'Bearer', expires_in: 3599, access_token: randomBytes(16).toString('hex') });
      if (f.grant_type !== 'authorization_code') return aadError(res, 'unsupported_grant_type', 70003);
      const c = codes.get(f.code);
      codes.delete(f.code);
      if (!c) return aadError(res, 'invalid_grant', 54005);
      if (c.redirectUri !== f.redirect_uri) return aadError(res, 'invalid_grant', 50011);
      if (c.method !== 'S256' || createHash('sha256').update(String(f.code_verifier || '')).digest('base64url') !== c.challenge) return aadError(res, 'invalid_grant', 501481);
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
      return json(res, 200, { token_type: 'Bearer', scope: 'openid email profile', expires_in: 3599, id_token: fake.sign(claims, header, withKey), access_token: randomBytes(16).toString('hex') });
    }
    return json(res, 404, { error: 'not_found' });
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  fake.base = `http://${host}:${server.address().port}`;
  fake.close = () => new Promise((resolve) => server.close(resolve));
  return fake;
}

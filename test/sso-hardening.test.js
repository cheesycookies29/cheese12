// The third security review's fixes (0.83, Sign in with Keycloak): addresses are plain ASCII and
// folded A-Z only (no Unicode look-alike can equal another account's sign-in email), and the engine
// never calls this computer, link-local or cloud-metadata addresses (private networks are allowed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blockedAddress, requestJson } from '../server/oidc.js';
import { EMAIL_RE, asciiLower, signInEmailOf } from '../server/sso-accounts.js';
import { matchKeycloakAccount } from '../server/keycloak.js';

test('email addresses: plain ASCII only, folded A-Z only', () => {
  for (const bad of ['Kevin@corp.com', 'ſam@corp.com', 'anaé@corp.com', 'ana@corp.com​', 'an a@corp.com']) assert.equal(EMAIL_RE.test(bad), false, JSON.stringify(bad));
  for (const good of ['Kevin@corp.com', 'ana.reyes+hr@lancastertechdev.com', "o'brien@corp.ph"]) assert.equal(EMAIL_RE.test(good), true, good);
  assert.equal(asciiLower('Kevin@CORP.com'), 'kevin@corp.com');
  assert.equal(signInEmailOf({ email: 'Kevin@Corp.com' }), 'kevin@corp.com');
  assert.equal(signInEmailOf({ email: 'Kevin@corp.com' }), null, 'a stored look-alike never matches');
});

test('a Keycloak email written with the KELVIN SIGN does not match the account kevin@corp.com', () => {
  const db = { data: { users: [{ id: 'u1', username: 'kevin', role: 'employee', active: true, email: 'kevin@corp.com' }] } };
  const claims = { iss: 'https://sso.corp.com/realms/x', sub: 's-1', email: 'Kevin@corp.com', email_verified: true };
  assert.throws(() => matchKeycloakAccount(db, claims, { domains: [] }), (e) => e.code === 'refused' && /ASCII/.test(e.reason));
});

test('addresses CORE never calls: loopback, this host, link-local, cloud metadata, and their IPv4-mapped forms', () => {
  for (const a of ['127.0.0.1', '127.8.8.8', '0.0.0.0', '169.254.169.254', '[::1]', '::', '::ffff:127.0.0.1', '::ffff:a9fe:a9fe', '::ffff:7f00:1', 'fe80::1', '[fe80::1%eth0]', 'fd00:ec2::254']) assert.equal(blockedAddress(a), true, a);
  for (const a of ['10.0.0.5', '172.16.0.1', '192.168.1.10', '52.95.110.1', '2600:1f18::1', 'fd12::1']) assert.equal(blockedAddress(a), false, a);
});

test('a call to a blocked address is refused before connecting', async () => {
  await assert.rejects(requestJson('https://169.254.169.254/latest/meta-data/'), /does not call/);
  await assert.rejects(requestJson('https://[::1]/realms/x/.well-known/openid-configuration'), /does not call/);
  await assert.rejects(requestJson('https://localhost/realms/x/.well-known/openid-configuration'), /does not call|ECONNREFUSED|EADDRBLOCKED/);
});

// Sign in with Microsoft (0.83): what the server and the browser both need to know. Nothing secret.
//
// PARKED in this release: Sign in with Keycloak (shared/keycloak.js) ships instead. Its code and tests
// stay; with MICROSOFT_OFFERED false, the Microsoft section (Admin panel → Sign-in & security), its
// sign-in button, its Users & Access column and its Settings center entry are not shown, the status
// carries nothing of it, and its routes answer "off" (server/sso-routes.js). Turning it back on is
// this one line, plus its guide text and screenshots (docs/shelved/microsoft-sign-in.md).
export const MICROSOFT_OFFERED = false;
//
// The modes an administrator chooses (Admin panel → Sign-in & security → Microsoft sign-in). Microsoft
// sign-in is always optional: when it is on, everyone can still sign in with their username and
// password. (A "required" value saved by an early 0.83 build is read as On.)
export const SSO_MODES = {
  off: 'Off',
  on: 'On, alongside username and password',
};

// Where Microsoft sends people back to CORE. The full address (shown to the administrator, entered in
// Microsoft Entra) is the site's address followed by this path.
export const SSO_CALLBACK_PATH = '/api/auth/microsoft/callback';
export const SSO_START_PATH = '/api/auth/microsoft/start';

// A sign-in with Microsoft that did not work comes back to the sign-in page as ?sso_error=<code>. The
// page shows the sentence; the reason in detail is only in the audit log. Every refusal about which
// CORE account (none, two, another domain, a guest, disabled, linked elsewhere…) is the one "refused":
// the sign-in page tells nobody which accounts exist or how they are set up.
export const SSO_ERRORS = {
  off: 'Microsoft sign-in is not turned on. Sign in with your username and password.',
  cancelled: 'The Microsoft sign-in was cancelled. Choose Sign in with Microsoft to try again.',
  expired: 'The Microsoft sign-in took too long, or was started in another window. Try again.',
  failed: 'CORE could not confirm your Microsoft sign-in. Try again; if it keeps happening, tell your administrator.',
  refused: "CORE couldn't sign you in with Microsoft. Ask your administrator.",
  busy: 'Too many sign-in attempts from this network. Wait a minute, then try again.',
};

// The message for a code from the address bar; anything unknown gets the general one.
export const ssoErrorMessage = (code) => (Object.hasOwn(SSO_ERRORS, code) ? SSO_ERRORS[code] : SSO_ERRORS.failed);

// Sign in with Keycloak (0.83): what the server and the browser both need to know. Nothing secret.
// The protocol is CORE's OpenID Connect engine (server/oidc.js), shared with the parked Sign in with
// Microsoft; Keycloak's own parts are in server/keycloak.js and server/keycloak-routes.js.
//
// The modes an administrator chooses (Admin panel → Sign-in & security → Keycloak sign-in). Always
// optional: when it is on, everyone can still sign in with their username and password.
export const KC_MODES = {
  off: 'Off',
  on: 'On, alongside username and password',
};

// The sign-in button's words, unless an administrator writes others (plain text, at most 40 characters).
export const KC_BUTTON_DEFAULT = 'Sign in with Keycloak';
export const KC_BUTTON_MAX = 40;

// Where Keycloak sends people back to CORE. The full address (shown to the administrator, entered in the
// Keycloak client's Valid redirect URIs) is the site's address followed by this path.
export const KEYCLOAK_CALLBACK_PATH = '/api/auth/keycloak/callback';
export const KEYCLOAK_START_PATH = '/api/auth/keycloak/start';

// A Keycloak sign-in that did not work comes back to the sign-in page as ?kc_error=<code>. The page
// shows the sentence; the reason in detail is only in the audit log. Every refusal about which CORE
// account (none, two, an unverified email, another domain, disabled, linked elsewhere…) is the one
// "refused": the sign-in page tells nobody which accounts exist or how they are set up. The button's
// words are the company's, so the sentences say "single sign-on", not a product name.
export const KC_ERRORS = {
  off: 'Single sign-on is not turned on. Sign in with your username and password.',
  cancelled: 'The single sign-on was cancelled. Try again, or sign in with your username and password.',
  expired: 'The single sign-on took too long, or was started in another window. Try again.',
  failed: 'CORE could not confirm your single sign-on. Try again; if it keeps happening, tell your administrator.',
  refused: "CORE couldn't sign you in with single sign-on. Ask your administrator.",
  busy: 'Too many sign-in attempts from this network. Wait a minute, then try again.',
};

// The message for a code from the address bar; anything unknown gets the general one.
export const kcErrorMessage = (code) => (Object.hasOwn(KC_ERRORS, code) ? KC_ERRORS[code] : KC_ERRORS.failed);

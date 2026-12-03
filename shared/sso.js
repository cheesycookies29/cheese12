// Sign in with Microsoft (0.83): what the server and the browser both need to know. Nothing secret.
//
// The modes an administrator chooses (Admin panel → Sign-in & security → Microsoft sign-in).
export const SSO_MODES = {
  off: 'Off',
  on: 'On, alongside passwords',
  required: 'Required for everyone except administrators',
};

// Where Microsoft sends people back to CORE. The full address (shown to the administrator, entered in
// Microsoft Entra) is the site's address followed by this path.
export const SSO_CALLBACK_PATH = '/api/auth/microsoft/callback';
export const SSO_START_PATH = '/api/auth/microsoft/start';

// A sign-in with Microsoft that did not work comes back to the sign-in page as ?sso_error=<code>. The
// page shows the sentence; the reason in detail is only in the audit log. None says which accounts exist.
export const SSO_ERRORS = {
  off: 'Microsoft sign-in is not turned on. Sign in with your username and password.',
  cancelled: 'The Microsoft sign-in was cancelled. Choose Sign in with Microsoft to try again.',
  expired: 'The Microsoft sign-in took too long, or was started in another window. Try again.',
  failed: 'CORE could not confirm your Microsoft sign-in. Try again; if it keeps happening, tell your administrator.',
  domain: 'Sign in with your company Microsoft account (your work email address).',
  'not-linked': "Your Microsoft account isn't linked to a CORE account. Ask your administrator.",
  'linked-elsewhere': 'Your CORE account is linked to a different Microsoft account. Ask your administrator.',
  ambiguous: 'More than one CORE account has your email address. Ask your administrator.',
  disabled: 'Your CORE account is disabled. Contact your administrator.',
  'no-modules': 'Your account type opens nothing that is turned on at the moment. Ask your administrator.',
  busy: 'Too many sign-in attempts from this network. Wait a minute, then try again.',
};

// The message for a code from the address bar; anything unknown gets the general one.
export const ssoErrorMessage = (code) => (Object.hasOwn(SSO_ERRORS, code) ? SSO_ERRORS[code] : SSO_ERRORS.failed);

// Said to someone whose password sign-in is off because the company requires Microsoft sign-in.
export const PASSWORD_OFF_MESSAGE = 'Your company signs in with Microsoft. Choose Sign in with Microsoft above.';

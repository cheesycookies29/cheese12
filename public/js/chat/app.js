// Chat (/chat/): a page of its own, like Help, for everyone signed in to CORE whose account type has
// chat (not Event staff). The chat button in the top bar of every module opens it in one reused tab.
// The conversations and the open one are drawn by public/js/chat.js (chatView); the server is
// server/chat.js.
import { api } from '../api.js';
import { html, mount } from '../ui.js';
import { icon, iconSvg } from '../icons.js';
import { ctx } from '../state.js';
import { chatView, hasChat, startChat } from '../chat.js';

const appEl = document.getElementById('app');
// Dark or light, the same choice as in CORE (stored per browser).
const isDark = () => document.documentElement.dataset.theme === 'dark';
function renderThemeButton() {
  const b = document.getElementById('theme-btn');
  b.innerHTML = iconSvg(isDark() ? 'sun' : 'moon');
  b.title = isDark() ? 'Light mode' : 'Dark mode';
  b.setAttribute('aria-label', b.title);
}
document.getElementById('theme-btn').addEventListener('click', () => {
  if (isDark()) delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = 'dark';
  try {
    localStorage.setItem('core-theme', isDark() ? 'dark' : 'light');
  } catch {}
  renderThemeButton();
});
document.getElementById('home-btn').innerHTML = iconSvg('home');
document.getElementById('help-btn').innerHTML = iconSvg('help');
renderThemeButton();

// Signed out on the way (the session ended, or signed out in another tab): say so, with the way back.
function signedOut() {
  document.body.classList.remove('booting');
  mount(appEl, html`<div class="card empty chat-none">${icon('lock', 40)}<h2>Sign in to CORE first</h2><p>Your session has ended. Sign in, then open Chat again from the chat button in the top bar.</p><p><a class="btn primary" href="/">Sign in</a></p></div>`);
}
window.addEventListener('auth:expired', signedOut);

let cleanup = null;
let seq = 0;
async function render() {
  const mine = ++seq;
  if (typeof cleanup === 'function') cleanup();
  cleanup = null;
  let id = '';
  try {
    id = decodeURIComponent(location.hash.replace(/^#\/?/, '').split('?')[0]);
  } catch {}
  const done = await chatView(appEl, id ? { id } : {});
  if (mine === seq) cleanup = done;
  else if (typeof done === 'function') done();
}

async function boot() {
  let status;
  try {
    status = await api.get('/api/auth/status');
  } catch {
    document.body.classList.remove('booting');
    return mount(appEl, html`<div class="card empty chat-none"><h2>Cannot reach the server</h2><p>Is CORE still running? Reload this page in a moment.</p></div>`);
  }
  ctx.applyStatus(status);
  // Not signed in, or a first password or 2-step verification still to set up: CORE itself first.
  if (!status.user) return signedOut();
  if (status.user.mustChangePassword || status.user.twoFactorSetupRequired) return location.replace('/');
  ctx.user = status.user;
  document.body.classList.remove('booting');
  if (!hasChat(status.user)) {
    return mount(appEl, html`<div class="card empty chat-none">${icon('comment', 40)}<h2>Chat is not part of your account type</h2><p>Event staff accounts open the Corp Comm YEP tool only.</p><p><a class="btn" href="/">Back to CORE</a></p></div>`);
  }
  window.addEventListener('hashchange', render);
  await render();
  startChat(); // the waiting request: new messages appear without reloading
}
boot();

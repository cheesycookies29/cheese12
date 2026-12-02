// Chat (/chat/): a page of its own, like Help, for every signed-in student, parent and employee. The
// chat button in each system's top bar opens it in its own tab. The conversations and the open one
// are drawn by public/js/account/chat.js (chatView); the server is server/chat.js.
import { api } from '../api.js';
import { html, mount } from '../ui.js';
import { ctx, applyBranding, setTheme, isDark, renderThemeButton, atlasWord, failureNotice } from '../shell.js';
import { iconSvg, icon } from '../icons.js';
import { chatView } from '../account/chat.js';
import { mountBell } from '../account/notifications.js';

const appEl = document.getElementById('app');
// Signed out: sign in, then back to this page (and the conversation that was asked for).
const signIn = () => `/?next=${encodeURIComponent(/^#\/[A-Za-z0-9-]{1,120}$/.test(location.hash) ? `/chat/${location.hash}` : '/chat/')}`;
document.getElementById('theme-btn').addEventListener('click', () => setTheme(!isDark()));
document.getElementById('home-btn').innerHTML = `${iconSvg('grid', 18)}<span class="act-label">All systems</span>`;
document.getElementById('help-btn').innerHTML = `${iconSvg('help', 18)}<span class="act-label">Help</span>`;
window.addEventListener('auth:expired', () => location.replace(signIn()));

let cleanup = null;
let seq = 0;
async function render() {
  const mine = ++seq;
  if (typeof cleanup === 'function') cleanup();
  cleanup = null;
  let id = '';
  try {
    id = decodeURIComponent(location.hash.replace(/^#\/?/, '').split('?')[0]);
  } catch {
    id = '-'; // a broken address: shown as a conversation that is not there
  }
  const done = await chatView(appEl, id ? { id } : {});
  if (mine === seq) cleanup = done;
  else if (typeof done === 'function') done();
  if (!appEl.querySelector('.chat-head-text h2')) document.title = 'Chat · ATLAS'; // a conversation sets its own title
}

async function boot() {
  let status;
  try {
    status = await api.get('/api/hub/status');
  } catch (err) {
    document.body.classList.remove('booting');
    return mount(appEl, failureNotice(err));
  }
  // Not signed in, or a first password or 2-step verification still to set up: the home page first.
  if (!status.user) return location.replace(signIn());
  if (status.user.mustChangePassword || status.user.twoFactorSetupRequired) return location.replace('/');
  ctx.info = status;
  ctx.user = status.user;
  applyBranding(status.branding);
  mount(document.getElementById('school-name'), atlasWord('Chat'));
  mount(document.getElementById('brand-sub'), html`${status.branding.schoolName}`);
  renderThemeButton();
  document.body.classList.remove('booting');
  if (status.user.role === 'applicant') {
    return mount(appEl, html`<div class="card empty chat-none">${icon('comment', 40)}<h2>Chat is for the school's students, parents and employees</h2><p>Questions about your application go to the HR office by email or in person.</p><a class="btn" href="/hris/#/jobs">Back to Job openings</a></div>`);
  }
  mountBell(document.getElementById('help-btn'), { user: status.user, here: '/' });
  window.addEventListener('hashchange', render);
  render();
}
boot();

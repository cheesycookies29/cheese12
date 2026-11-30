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
const SIGN_IN = `/?next=${encodeURIComponent('/chat/')}`;
document.getElementById('theme-btn').addEventListener('click', () => setTheme(!isDark()));
document.getElementById('home-btn').innerHTML = iconSvg('grid');
document.getElementById('help-btn').innerHTML = iconSvg('help');
window.addEventListener('auth:expired', () => location.replace(SIGN_IN));

let cleanup = null;
let seq = 0;
async function render() {
  const mine = ++seq;
  if (typeof cleanup === 'function') cleanup();
  cleanup = null;
  const id = decodeURIComponent(location.hash.replace(/^#\/?/, '').split('?')[0]);
  const done = await chatView(appEl, id ? { id } : {});
  if (mine === seq) cleanup = done;
  else if (typeof done === 'function') done();
  const title = appEl.querySelector('.chat-head-text h2')?.textContent;
  document.title = title ? `${title} · Chat · ATLAS` : 'Chat · ATLAS';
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
  if (!status.user) return location.replace(SIGN_IN);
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

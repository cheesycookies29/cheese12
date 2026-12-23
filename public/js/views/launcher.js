// CORE home: the first page after sign-in. The Today line (greeting, attendance and what is due),
// the modules this account can open (with a few live figures), its tools, administration, the
// company's forms, and the roadmap in one quiet row at the end.
// 0.87 (design QA of the home): the page is drawn at once from what the browser knows and its
// figures fill in as they arrive (it waited for the slowest of about 15 requests); what cannot be
// opened yet (modules coming soon, integrations) is one row at the end, not cards taller than the
// modules; an account whose only work is a tool (Event staff) finds it first, or is told why there
// is nothing to open.
import { api } from '../api.js';
import { ctx, can, mayUseModule, moduleOn, panelAccess, shown, leaveName, roleLabel } from '../state.js';
import { greetingAt, dateLabel, attendanceToday, attendanceText, missedText, dueLinks, greetName, peso } from '/shared/home-today.js';
import { clockFromButton } from '../clock.js';
import { MODULES, MODULE_TOOLS, INTEGRATIONS, TOOLS } from '../modules.js';
import { confinedTo } from '/shared/roles.js';
import { roleOverrides } from '/shared/roles.js';
import { unseenCount } from '../devlog-seen.js';
import { html, mount, toast, fmtDate } from '../ui.js';
import { icon, glyph } from '../icons.js';
import { homeForms } from './forms.js';
import { carousel } from '../carousel.js';

// A module this account opens as self-service, not to run it: HR as My Home, the Service Desk as
// My tickets. Its tile says what it does for them (QA HL-07, HU-09).
// IT Assets as My Assets (0.90, QA HU-6); HR for someone who only reads the employee records
// (a Project Manager), whose card promised approvals and payroll.
const selfView = (id) => (id === 'hr' ? !can('employees.view') && !can('dashboard') : id === 'helpdesk' ? !can('helpdesk.agent') : id === 'assets' ? !can('assets.view') : false);
const viewOnly = (id) => id === 'hr' && can('employees.view') && !can('dashboard') && !can('leave.manage') && !can('payroll.view') && !can('attendance.view');
const taglineOf = (m) => (selfView(m.id) && m.selfTagline) || (viewOnly(m.id) && m.viewTagline) || m.tagline;
const descriptionOf = (m) => (selfView(m.id) && m.selfDescription) || (viewOnly(m.id) && m.viewDescription) || m.description;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// How long the home waits for a figure or a count before it goes without (0.93, QA HU-1: one request
// that never answered held the whole page, the Clock in button included).
const FIGURE_WAIT = 8000;
// The attendance and the company's forms wait a little longer: they say so when they give up.
const LIST_WAIT = 10000;
// A promise that settles by then, whatever it does (undefined when it had not).
const inTime = (p, ms = FIGURE_WAIT) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);

// A few live figures per module, only from data this user may see (none from a module turned off).
// fetchOnce: the page's requests, each asked once (the Today line asks some of the same).
// lead: the figure a compact tile shows, the one that asks for something to be done (0.93, QA HU-5:
// it showed the first, a count of stock or of employees).
async function moduleStats(fetchOnce) {
  const MOD = [[/^\/api\/(employees|requests)/, 'hr'], [/^\/api\/(assets|inventory|asset-reports|me\/assets)/, 'assets'], [/^\/api\/helpdesk/, 'helpdesk'], [/^\/api\/crm/, 'crm'], [/^\/api\/pm/, 'projects'], [/^\/api\/docs/, 'documents'], [/^\/api\/customapp/, 'customapp']];
  const get = (url) => (mayUseModule(MOD.find(([re]) => re.test(url))?.[1]) ? fetchOnce(url).catch(() => null) : null);
  // An employee's own HR figures (QA HL-10, HU-25): leave left and the latest payslip, as on My Home.
  const ownHr = selfView('hr') && can('self') && ctx.user.employeeId && mayUseModule('hr');
  const mineHr = (url) => (ownHr ? fetchOnce(url).catch(() => null) : null);
  const lead = {};
  // A figure that asks for something, kept as the module's lead unless one more urgent came first.
  const urgent = (id, list, f) => {
    list.push(f);
    lead[id] ||= f;
  };
  const [employees, requests, assets, inventory, mine, reports, desk, myTickets, crm, pm, myDocs, received, events, balances, payslips] = await Promise.all([
    can('employees.view') ? get('/api/employees') : null,
    can('leave.manage') ? get('/api/requests/summary') : null,
    can('assets.view') ? get('/api/assets') : null,
    can('assets.view') ? get('/api/inventory') : null,
    !can('assets.view') && ctx.user.employeeId ? get('/api/me/assets') : null,
    can('assets.view') ? get('/api/asset-reports/summary') : null,
    can('helpdesk.agent') ? get('/api/helpdesk/summary') : null,
    can('helpdesk.agent') ? null : get('/api/helpdesk/mine'),
    can('crm.view') ? get('/api/crm/overview') : null,
    can('pm.view') || ctx.user.inProjects ? get('/api/pm/overview') : null,
    get('/api/docs/list?view=mine'),
    get('/api/docs/list?view=received'),
    can('customapp.use') ? get('/api/customapp/events') : null,
    mineHr('/api/me/leave-balances'),
    mineHr('/api/me/payslips'),
  ]);
  const hr = [];
  if (employees) hr.push(`${employees.filter((e) => e.status === 'Active').length} active employees`);
  if (requests?.pending) urgent('hr', hr, `${requests.pending} pending request${requests.pending === 1 ? '' : 's'}`);
  for (const b of (balances || []).filter((x) => x.credits != null && x.remaining != null).slice(0, 2)) hr.push(`${b.name}: ${plural(b.remaining, 'day')} left`);
  const slip = (payslips || []).find((x) => x.status !== 'voided');
  if (slip) hr.push(`Latest payslip: ${fmtDate(slip.periodStart, { month: 'short', day: 'numeric' })} – ${fmtDate(slip.periodEnd, { month: 'short', day: 'numeric' })}`);
  const assetsOut = [];
  if (assets) assetsOut.push(`${assets.filter((a) => a.status !== 'retired' && a.status !== 'lost').length} assets`, `${assets.filter((a) => a.status === 'assigned').length} assigned`);
  const low = inventory?.filter((i) => i.quantity <= i.reorderLevel).length;
  if (low) urgent('assets', assetsOut, `${low} low stock`);
  if (reports?.active) urgent('assets', assetsOut, `${reports.active} open problem report${reports.active === 1 ? '' : 's'}`);
  if (mine?.assets.length) assetsOut.push(`${mine.assets.length} item${mine.assets.length === 1 ? '' : 's'} assigned to you`);
  const helpdesk = [];
  if (desk) {
    helpdesk.push(`${desk.open} open ticket${desk.open === 1 ? '' : 's'}`);
    // Overdue first on a tile, then waiting on a reply (the card keeps its order).
    if (desk.overdue) lead.helpdesk = `${desk.overdue} ticket${desk.overdue === 1 ? '' : 's'} overdue`;
    if (desk.awaiting) urgent('helpdesk', helpdesk, `${desk.awaiting} awaiting reply`);
    if (desk.overdue) helpdesk.push(`${desk.overdue} overdue`);
  }
  const myOpen = myTickets?.filter((t) => !['resolved', 'closed'].includes(t.status)).length;
  if (myOpen) helpdesk.push(`${myOpen} open ticket${myOpen === 1 ? '' : 's'} of yours`);
  const sales = [];
  if (crm) {
    if (crm.openCount) sales.push(`${peso(crm.openValue)} in ${plural(crm.openCount, 'open deal')}`);
    if (crm.bids.length) sales.push(`${crm.bids.length} bid${crm.bids.length === 1 ? '' : 's'} being prepared`);
    const due = crm.myTasksDue ?? crm.myTasks.length;
    if (due) urgent('crm', sales, `${due} task${due === 1 ? '' : 's'} due for you`);
    if (crm.newLeads) urgent('crm', sales, `${crm.newLeads} new lead${crm.newLeads === 1 ? '' : 's'}`);
  }
  const projects = [];
  if (pm) {
    const n = pm.counts.open;
    projects.push(`${n} open project${n === 1 ? '' : 's'}`);
    const risk = pm.counts.amber + pm.counts.red;
    if (pm.counts.myOpen) lead.projects = `${pm.counts.myOpen} task${pm.counts.myOpen === 1 ? '' : 's'} of yours${pm.counts.myOverdue ? `, ${pm.counts.myOverdue} overdue` : ''}`;
    if (risk) urgent('projects', projects, `${risk} at risk or off track`);
    if (pm.counts.myOpen) projects.push(`${pm.counts.myOpen} task${pm.counts.myOpen === 1 ? '' : 's'} of yours${pm.counts.myOverdue ? `, ${pm.counts.myOverdue} overdue` : ''}`);
  }
  // Documents (0.67): your own, and files received through your upload links waiting for review.
  const documents = [];
  if (myDocs?.documents.length) documents.push(`${myDocs.documents.length} document${myDocs.documents.length === 1 ? '' : 's'} of yours`);
  if (received?.documents.length) urgent('documents', documents, `${received.documents.length} received file${received.documents.length === 1 ? '' : 's'} to review`);
  // CUSTOM APP (0.71): the events this account is part of.
  const customapp = [];
  if (events?.events.length) {
    customapp.push(`${events.events.length} event${events.events.length === 1 ? '' : 's'}`);
    for (const e of events.events.filter((x) => x.status === 'live')) urgent('customapp', customapp, `${e.name}: ${e.counts.checkedIn} checked in`);
  }
  return { stats: { hr, assets: assetsOut, helpdesk, crm: sales, projects, documents, customapp }, lead };
}

// The Today line's counts (0.80; sales tasks and tickets assigned to you, 0.93 QA HU-6), from its own
// requests: it no longer waits for every card's figures (QA HU-1). failed: those that could not be
// read, whose links stay without a number (QA HU-2).
async function dueCounts(fetchOnce) {
  const failed = [];
  const asked = [];
  const ask = (on, id, url) => (on ? (asked.push(id), fetchOnce(url).catch(() => {
    failed.push(id);
    return null;
  })) : null);
  const [approvals, pm, crm, desk, mine] = await Promise.all([
    ask(ctx.user.isApprover && mayUseModule('hr'), 'approvals', '/api/approvals/summary'),
    ask((can('pm.view') || ctx.user.inProjects) && mayUseModule('projects'), 'tasks', '/api/pm/overview'),
    ask(can('crm.view') && mayUseModule('crm'), 'sales', '/api/crm/overview'),
    ask(can('helpdesk.agent') && mayUseModule('helpdesk'), 'awaiting', '/api/helpdesk/summary'),
    ask(!can('helpdesk.agent') && mayUseModule('helpdesk'), 'tickets', '/api/helpdesk/mine'),
  ]);
  // An answer of another shape (0.93 bug hunt): those counts as not read, not the line's placeholders forever.
  try {
    return dueFrom(approvals, pm, crm, desk, mine, failed);
  } catch {
    return { failed: asked };
  }
}
function dueFrom(approvals, pm, crm, desk, mine, failed) {
  return {
    approvals: approvals?.pending || 0,
    myOpen: pm?.counts.myOpen || 0,
    myOverdue: pm?.counts.myOverdue || 0,
    salesDue: crm ? crm.myTasksDue ?? crm.myTasks.length : 0,
    salesOverdue: crm?.myTasksOverdue || 0,
    awaiting: desk?.mineAwaiting || 0,
    ticketReplies: mine?.filter((t) => t.status === 'pending').length || 0,
    failed,
  };
}

// How the page looked last time for this account (how many links in the Today line, figures on each
// card, the forms' height), so it is drawn that size while its data loads and nothing jumps (0.90,
// QA HL-1, HL-19). Only counts and a height are kept, never a figure or a name.
const SHAPE_KEY = 'core-home-shape';
function lastShape() {
  try {
    const s = JSON.parse(localStorage.getItem(SHAPE_KEY) || 'null');
    return s && s.user === ctx.user.id ? s : null;
  } catch {
    return null;
  }
}
function keepShape(part) {
  try {
    localStorage.setItem(SHAPE_KEY, JSON.stringify({ ...lastShape(), ...part, user: ctx.user.id }));
  } catch {}
}
// Grey lines in place of what is loading (hidden from screen readers: the page says it is loading).
const skelLines = (n) => html`<ul class="sys-figs skel" aria-hidden="true">${Array.from({ length: n }, () => html`<li></li>`)}</ul>`;

// The Today line keeps attendance for accounts linked to an employee (My Home's clock: self-service
// is HR's, so it follows that module).
const keepsAttendance = () => can('self') && Boolean(ctx.user.employeeId) && mayUseModule('hr');
// The employee's own records of the last few weeks: today's, and one left open (not clocked out).
// LOAD_FAILED when they could not be read: the band says so, with Try again (QA HU-1: the line
// vanished and so did the Clock in button, without a word).
const LOAD_FAILED = 'failed';
const recentEntries = () => {
  const from = new Date(Date.now() - 35 * 86400000).toISOString().slice(0, 10);
  return api.get(`/api/me/time-entries?from=${from}`, { timeout: LIST_WAIT }).catch(() => LOAD_FAILED);
};

// The attendance in words, with its time in bold ("In since **8:42 AM** · 3 h 10 min").
const attWords = (att) => {
  const [before, time, after] = attendanceText(att, { leaveName }).split(/(\d{1,2}:\d{2} [AP]M)/);
  return time ? html`${before}<b>${time}</b>${after}` : before;
};

// The Today line (0.80), in place of the banner: one band with the greeting and the date (Philippine
// time), the attendance with its Clock in or Clock out button, and up to three links to what is due.
// entries: undefined while they load (a line of the same height, so nothing jumps), null when this
// account keeps no attendance. A day never clocked out is said under it (0.87, QA HU-01).
function todayLine(u, entries, due, pending = null) {
  const now = new Date();
  const failed = entries === LOAD_FAILED;
  const att = entries && !failed ? attendanceToday(entries, now) : null;
  const links = dueLinks(due);
  const LINK_ICON = { approvals: 'checkCircle', tasks: 'task', sales: 'briefcase', awaiting: 'inbox', tickets: 'ticket' };
  const clockBtn = att?.canOut
    ? html`<button type="button" class="btn today-btn" id="today-clock-btn" data-action="out">${icon('clock', 16)} Clock out</button>`
    : att?.canIn ? html`<button type="button" class="btn primary today-btn" id="today-clock-btn" data-action="in">${icon('clock', 16)} Clock in</button>` : '';
  const clock = failed
    ? html`<div class="today-clock" id="today-clock" data-state="error" tabindex="-1" role="alert"><span class="today-dot" aria-hidden="true"></span><span class="today-att" id="today-att">Couldn't load your attendance.</span><button type="button" class="btn today-btn" id="today-clock-btn" data-action="retry">${icon('rotateCw', 16)} Try again</button>${mayUseModule('hr') && can('self') ? html`<a class="today-alt" href="#/me">Open My Home</a>` : ''}</div>`
    : att
    ? html`<div class="today-clock" id="today-clock" data-state="${att.state}" tabindex="-1"><span class="today-dot" aria-hidden="true"></span><span class="today-att" id="today-att">${attWords(att)}</span>${clockBtn}</div>`
    : entries === undefined && keepsAttendance() ? html`<div class="today-clock" id="today-clock" data-state="loading" aria-busy="true"><span class="today-dot" aria-hidden="true"></span><span class="today-att" id="today-att">Checking your attendance…</span></div>` : '';
  return html`<div class="hub-wrap today-row">
      ${ctx.brand?.logo ? html`<img class="today-logo" src="${ctx.brand.logo}" alt="${ctx.settings.companyName}" />` : ''}
      <div class="today-hello"><h1 id="today-greeting">${greetingAt(now)}, ${greetName(u.name)}</h1><p id="today-date">${dateLabel(now)}</p></div>
      ${clock}
      ${links.length ? html`<nav class="today-due" id="today-due" aria-label="Due for you">${links.map((l) => html`<a class="today-link${l.late ? ' late' : ''}${l.unknown ? ' unknown' : ''}" href="${l.href}" data-due="${l.id}" title="${l.title}" aria-label="${l.label}: ${l.title}">${icon(LINK_ICON[l.id], 16)}<span>${l.label}</span>${l.count ? html` <b>${l.count}</b>` : ''}</a>`)}${due?.failed?.length ? html`<button type="button" class="today-retry" id="today-due-retry" title="Count what is due for you again">${icon('rotateCw', 14)} <span>Couldn't count · Try again</span></button>` : ''}</nav>`
        : pending?.links ? html`<div class="today-due skel" aria-hidden="true">${Array.from({ length: pending.links }, () => html`<span class="today-link"></span>`)}</div>` : ''}
      ${att?.missed ? html`<p class="today-missed" id="today-missed" role="note">${icon('alert', 16)} ${missedText(att)}</p>` : pending?.missed && entries === undefined ? html`<p class="today-missed skel" aria-hidden="true"></p>` : ''}
    </div>`;
}

// What is on the page, from what the browser knows now (an administrator may turn a module off or
// change an account type while it is open: drawn again then).
function pageLists() {
  // A module the company turned off is gone, except for administrators, who see it marked Off.
  const live = MODULES.filter((m) => m.status === 'live' && m.section !== 'tools' && mayUseModule(m.id));
  // The roadmap: modules coming soon and the integrations, unless an administrator hid them (0.63).
  const soon = MODULES.filter((m) => m.status !== 'live' && shown(m.id));
  const integrations = INTEGRATIONS.filter((i) => shown(i.id));
  // Tools (0.64): off for the company, only administrators see them (marked Off); and the modules
  // shown as tools (Corp Comm YEP tool, 0.75.2), for those who can open them.
  const tools = [...TOOLS.filter((t) => mayUseModule(t.id)),
    ...MODULE_TOOLS.filter((m) => mayUseModule(m.id) && ctx.moduleHome(m.id)).map((m) => ({ ...m, home: ctx.moduleHome(m.id) }))];
  const open = live.filter((m) => ctx.moduleHome(m.id)).length;
  return { live, soon, integrations, tools, open };
}

// Coming back to the home (QA HU-3, HU-16): where the page was scrolled, the page of the modules'
// and forms' rows, and the link you left from (focused again, so the keyboard carries on from it).
// Kept for this tab when a link on the home is followed; used when the page before is that link's.
const RETURN_KEY = 'core-home-return';
function rememberReturn(el, link) {
  const href = link.getAttribute('href') || '';
  if (!href.startsWith('#/')) return;
  const state = {
    user: ctx.user?.id,
    to: href.slice(1).split('?')[0],
    y: Math.round(window.scrollY),
    track: el.querySelector('#sys-track')?.scrollLeft || 0,
    forms: el.querySelector('#fm-track')?.scrollLeft || 0,
    module: link.closest('[data-module]')?.dataset.module || null,
    tool: link.closest('[data-tool]')?.dataset.tool || null,
    href,
    at: Date.now(),
  };
  try {
    sessionStorage.setItem(RETURN_KEY, JSON.stringify(state));
  } catch {}
}
function returning() {
  let s = null;
  try {
    s = JSON.parse(sessionStorage.getItem(RETURN_KEY) || 'null');
    sessionStorage.removeItem(RETURN_KEY);
  } catch {}
  const ok = s && s.user === ctx.user?.id && ctx.prevPath && s.to === ctx.prevPath && Date.now() - s.at < 2 * 3600000;
  // Anything the person does meanwhile (scroll, a key, a tap) is left alone. Not the scroll
  // position: the browser moves it itself when the content above grows (scroll anchoring).
  let used = false;
  if (ok) {
    const stop = () => {
      used = true;
      for (const t of ['wheel', 'touchstart', 'keydown', 'pointerdown']) window.removeEventListener(t, stop, true);
    };
    for (const t of ['wheel', 'touchstart', 'keydown', 'pointerdown']) window.addEventListener(t, stop, { capture: true, passive: true });
    setTimeout(stop, 15000);
  }
  return {
    // Once when the page is drawn, again when its figures are in (the page may have been too short
    // for the scroll before), and when the forms are: only if the person did nothing in between.
    restore(again = false) {
      if (!ok || used) return;
      const track = document.getElementById('sys-track');
      if (track && s.track) track.scrollLeft = s.track;
      const forms = document.getElementById('fm-track');
      if (forms && s.forms) forms.scrollLeft = s.forms;
      window.scrollTo(0, s.y);
      const scope = document.getElementById('app');
      const key = s.module ? `[data-module="${s.module}"]` : s.tool ? `[data-tool="${s.tool}"]` : null;
      const sel = `a[href="${CSS.escape(s.href)}"]`;
      const candidates = [...scope.querySelectorAll(key ? `${key} a[href], a${key}` : sel)].filter((a) => a.offsetParent !== null);
      const link = candidates.find((a) => a.matches(sel)) || candidates[0];
      // Later calls: the link may have loaded since (the forms' "All N"); the greeting held the place.
      if (link && (!again || document.activeElement === document.body || document.activeElement?.id === 'today-greeting')) link.focus({ preventScroll: true });
      else if (!again && !link) {
        const h1 = document.getElementById('today-greeting');
        h1?.setAttribute('tabindex', '-1');
        h1?.focus({ preventScroll: true });
      }
    },
  };
}

export async function launcherView(el) {
  const u = ctx.user;
  // What the figures, the attendance and the counts are, once they arrive (until then: none).
  // dueLoaded: the Today line's counts are in (they come on their own, before or after the figures).
  const data = { stats: {}, lead: {}, due: {}, entries: undefined, devlogNew: 0, feedbackNew: 0, loaded: false, dueLoaded: false, shape: lastShape() };
  let L = pageLists();

  const card = (m) => {
    const home = ctx.moduleHome(m.id);
    const figures = data.stats[m.id] || [];
    const off = !moduleOn(m.id);
    const top = html`<span class="sys-top"><span class="sys-ic">${glyph(m.glyph, 26)}</span>${off ? html`<span class="badge gray" title="Turned off for the company: only administrators see it">${icon('lock', 12)} Off</span>` : ''}</span>`;
    // Named after the module, its description and figures read after it (QA HU-15: the whole card,
    // about 30 words, was the link's name); "Open", not a second name for it (QA HL-8).
    const wait = !data.loaded && !off ? data.shape?.figs?.[m.id] ?? 2 : 0;
    return home
      ? html`<a class="sys-card" href="#${home}" data-module="${m.id}" aria-labelledby="card-name-${m.id}" aria-describedby="card-desc-${m.id} card-figs-${m.id}">
          ${top}
          <strong class="sys-name" id="card-name-${m.id}">${m.name}</strong>
          <p id="card-desc-${m.id}">${descriptionOf(m)}</p>
          ${off ? html`<ul class="sys-figs" id="card-figs-${m.id}"><li>Off for the company. Only administrators see it; turn it on under Admin panel → Modules.</li></ul>` : figures.length ? html`<ul class="sys-figs" id="card-figs-${m.id}">${figures.map((f) => html`<li>${f}</li>`)}</ul>` : wait ? skelLines(wait) : ''}
          <span class="sys-open" aria-hidden="true">Open ${icon('chevronRight', 16)}</span>
        </a>`
      : html`<div class="sys-card locked" data-module="${m.id}" aria-disabled="true">
          ${top}
          <strong class="sys-name">${m.name}</strong>
          <p>${m.description}</p>
          <span class="sys-open">${icon('lock', 14)} No access · ask your administrator</span>
        </div>`;
  };
  // A module this account can open, with its star: pinned ones come first on this page (0.40).
  const pinned = () => (ctx.user.favoriteModules || []).filter((id) => L.live.some((m) => m.id === id && ctx.moduleHome(id)));
  const star = (m, size) => {
    const on = pinned().includes(m.id);
    // A fixed name and the pressed state (QA HU-15: "Unpin X, pressed" said it twice).
    return html`<button type="button" class="sys-pin" data-pin="${m.id}" aria-pressed="${on ? 'true' : 'false'}" aria-label="Pin ${m.name} to the front" title="${on ? 'Pinned to the front: click to unpin' : 'Pin to the front'}">${icon('star', size)}</button>`;
  };
  const slot = (m) => html`<div class="sys-slot${pinned().includes(m.id) ? ' pinned' : ''}" data-module="${m.id}">${card(m)}${star(m, 18)}</div>`;
  // Pinned modules first (in the order pinned), then the others this account can open, then locked ones.
  const ordered = () => {
    const openable = L.live.filter((m) => ctx.moduleHome(m.id));
    const first = pinned().map((id) => openable.find((m) => m.id === id));
    return [...first, ...openable.filter((m) => !first.includes(m)), ...L.live.filter((m) => !ctx.moduleHome(m.id))];
  };
  const trackItems = () => html`${ordered().map((m) => (ctx.moduleHome(m.id) ? slot(m) : card(m)))}`;

  // The compact view (0.46): every module at once as a small tile in a grid, in the same order,
  // with the same star; the first live figure (or what the module does) under its short name, in
  // two lines on every tile, used or not, so every tile is the same height (QA 0.68.1, 0.90 HU-9).
  const mini = (m) => {
    const home = ctx.moduleHome(m.id);
    const off = !moduleOn(m.id);
    const sub = !home ? 'No access' : off ? 'Off for the company' : data.lead[m.id] || (data.stats[m.id] || [])[0] || taglineOf(m);
    const cls = `sys-mini${!home ? ' locked' : ''}${m.accent ? ` accent-${m.accent}` : ''}`;
    const inner = html`<span class="sys-ic">${glyph(m.glyph, 20)}</span><span class="grow"><strong>${m.short || m.name}</strong><small>${!home ? html`${icon('lock', 11)} ` : ''}${sub}</small></span>`;
    if (!home) return html`<div class="${cls}" data-module="${m.id}" aria-disabled="true" title="${m.short || m.name}: no access, ask your administrator">${inner}</div>`;
    // The line under the name may be cut on a narrow tile: the tooltip has all of it (QA HU-9).
    return html`<div class="sys-mini-slot${pinned().includes(m.id) ? ' pinned' : ''}" data-module="${m.id}"><a class="${cls}" href="#${home}" title="${m.short || m.name}: ${sub}">${inner}</a>${star(m, 16)}</div>`;
  };
  const compactItems = () => html`${ordered().map(mini)}`;
  // Tools (0.64): work anyone can do, whatever their module (PDF Studio), and the modules shown as
  // tools (the YEP tool, with its live events' check-ins: QA HU-06, fetched and never shown before).
  const toolFigs = (t) => (moduleOn(t.id) ? data.stats[t.id] || [] : []);
  // The modules' card (QA HL-7: they wore the integrations' look), named like them (QA HU-15, HL-8).
  const toolCard = (t) => html`<a class="sys-card tool-card" href="#${t.home}" data-tool="${t.id}" aria-labelledby="tool-name-${t.id}" aria-describedby="tool-desc-${t.id} tool-figs-${t.id}">
      <span class="sys-top"><span class="sys-ic">${glyph(t.glyph, 26)}</span>${moduleOn(t.id) ? '' : html`<span class="badge gray" title="Turned off for the company: only administrators see it">${icon('lock', 12)} Off</span>`}</span>
      <strong class="sys-name" id="tool-name-${t.id}">${t.name}</strong>
      <p id="tool-desc-${t.id}">${t.description}</p>
      ${toolFigs(t).length ? html`<ul class="sys-figs" id="tool-figs-${t.id}">${toolFigs(t).map((f) => html`<li>${f}</li>`)}</ul>` : html`<ul class="int-feats" id="tool-figs-${t.id}" aria-label="What it does">${t.features.map((f) => html`<li>${f}</li>`)}</ul>`}
      <span class="sys-open" aria-hidden="true">Open ${icon('chevronRight', 16)}</span>
    </a>`;
  const toolSub = (t) => (moduleOn(t.id) ? (toolFigs(t).length && data.lead[t.id]) || toolFigs(t)[0] || t.tagline : 'Off for the company');
  const toolMini = (t) => html`<a class="sys-mini tool-mini" href="#${t.home}" data-tool="${t.id}" title="${t.short || t.name}: ${toolSub(t)}"><span class="sys-ic">${glyph(t.glyph, 20)}</span><span class="grow"><strong>${t.short || t.name}</strong><small>${toolSub(t)}</small></span></a>`;
  // The roadmap (0.87, QA HL-01): what is coming, in one quiet row at the end, open the first time
  // and folded after that (it was cards taller than the modules people can open); once someone opens
  // or folds it, it stays that way in this browser (0.90, QA HU-11).
  const ROADMAP_SEEN = 'core-home-roadmap-seen';
  const ROADMAP_KEY = 'core-home-roadmap';
  let roadmapOpen = true;
  try {
    const kept = localStorage.getItem(ROADMAP_KEY);
    if (kept === 'open' || kept === 'closed') roadmapOpen = kept === 'open';
    else roadmapOpen = localStorage.getItem(ROADMAP_SEEN) !== '1';
    // Seen only once there was something in it (an administrator may have hidden it all for now).
    if (L.soon.length || L.integrations.length) localStorage.setItem(ROADMAP_SEEN, '1');
  } catch {}
  // What each one is, written out (QA HU-12: only in a tooltip, which keyboard and touch never see);
  // all grey, C-suite too (QA HL-18: its gold chip looked available).
  const roadItem = (x, kind) => html`<li class="road-item" data-${kind}="${x.id}"><span class="road-ic" aria-hidden="true">${glyph(x.glyph, 18)}</span><span><strong>${x.short || x.name}</strong> <small>${kind === 'integration' ? 'Integration' : 'Module'}</small><span class="road-desc">${x.description}</span></span></li>`;
  const roadmap = () => (L.soon.length || L.integrations.length ? html`<section class="hub-wrap roadmap-section" id="roadmap-section" aria-labelledby="roadmap-heading">
      <details class="roadmap" id="roadmap" ${roadmapOpen ? 'open' : ''}>
        <summary><h2 id="roadmap-heading">${icon('clock')} Coming to CORE</h2><span class="muted small">${[L.soon.length && plural(L.soon.length, 'module'), L.integrations.length && plural(L.integrations.length, 'integration')].filter(Boolean).join(' and ')} · not available yet</span><span class="road-chev" aria-hidden="true">${icon('chevronDown', 18)}</span></summary>
        <ul class="road-row">${L.soon.map((m) => roadItem(m, 'module'))}${L.integrations.map((i) => roadItem(i, 'integration'))}</ul>
      </details>
    </section>` : '');

  // Cards (the sliding row) or Compact (all at once): kept in this browser, like the theme. Until
  // someone chooses, every screen starts in Compact (0.75.4). The whole page follows it, the
  // company's forms included (QA HL-04).
  const VIEW_KEY = 'core-home-view';
  let view = 'compact';
  try {
    const chosen = localStorage.getItem(VIEW_KEY);
    if (chosen === 'compact' || chosen === 'cards') view = chosen;
  } catch {}
  const viewSwitch = () => html`<div class="seg-btns sys-view" role="group" aria-label="How to show the modules">${[['cards', 'Cards'], ['compact', 'Compact']].map(([k, label]) => html`<button type="button" data-view="${k}" class="${view === k ? 'active' : ''}" aria-pressed="${view === k ? 'true' : 'false'}" title="${k === 'compact' ? 'Every module at once, in a grid' : 'Large cards with live figures, in a sliding row'}">${label}</button>`)}</div>`;
  const compactCls = () => (view === 'compact' ? ' compact' : '');

  // Administration: the Admin panel first, then shortcuts to the pages used most. Right after the
  // modules and tools for an administrator (QA HL-08: it was the last thing on the page).
  const adminTiles = () => [
    // Lines short enough for one line (QA HL-6). "Users & Access" is that page's name everywhere.
    can('users.manage') && ['/admin/users', 'user-gear', 'Users & Access', 'Accounts and sign-in'],
    can('settings.center') && ['/admin/config', 'magnifying-glass', 'Settings center', 'Every setting, with undo'],
    can('devlog.view') && ['/admin/devlog', 'code', 'Dev log', 'Changes by release', data.devlogNew],
    can('feedback.view') && ['/admin/feedback', 'chat-circle-text', 'Feedback inbox', 'What users are telling you', data.feedbackNew],
  ].filter(Boolean).map(([href, ic, title, sub, count]) => html`<a class="admin-tile" href="#${href}"><span class="ic-box">${glyph(ic, 20)}</span><span class="grow"><strong>${title}</strong><small>${sub}</small></span>${count ? html`<span class="count">${count} new</span>` : icon('chevronRight', 16)}</a>`);

  // "Your modules": the modules; for an account that opens none but a tool (Event staff), its tools
  // in their place; for one that opens nothing, why, and what to do (QA HL-02, HU-06).
  const modulesSection = () => {
    if (!L.open && L.tools.length) return html`<section class="hub-wrap sys-section int-section tool-section${compactCls()}" id="tool-section" aria-labelledby="tool-heading">
        <div class="card-head"><h2 id="tool-heading">${icon('toggles')} Your tools</h2><div class="sys-nav">${viewSwitch()}</div></div>
        <div class="int-grid" id="tool-grid">${L.tools.map(toolCard)}</div>
        <div class="sys-compact" id="tool-compact">${L.tools.map(toolMini)}</div>
      </section>`;
    if (!L.open) return html`<section class="hub-wrap sys-section" id="sys-section" aria-labelledby="sys-heading">
        <div class="card-head"><h2 id="sys-heading">${icon('grid')} Your modules</h2></div>
        <div class="card empty home-empty" id="home-empty">${icon('lock', 32)}<h3>Nothing to open yet</h3>
          <p>${offForYou().length ? `${offForYou().join(' and ')} ${offForYou().length === 1 ? 'is' : 'are'} turned off for the company, and your account type (${roleLabel(u.role)}) opens nothing else. Ask your administrator to turn ${offForYou().length === 1 ? 'it' : 'them'} on.` : `Your account type (${roleLabel(u.role)}) opens none of the modules that are turned on for the company. Ask your administrator to give your account access, or to turn on the module you need.`}</p></div>
      </section>`;
    return html`<section class="hub-wrap sys-section${compactCls()}" id="sys-section">
      <div class="card-head"><h2 id="sys-heading">${icon('grid')} Your modules</h2>
        <div class="sys-nav"><span class="muted small sys-count">${L.open} of ${L.live.length} available to you</span>${viewSwitch()}
          <span class="sys-arrows" hidden><button type="button" class="icon-btn" id="sys-prev" aria-label="Previous modules" aria-controls="sys-track">${icon('chevronLeft', 18)}</button><button type="button" class="icon-btn" id="sys-next" aria-label="More modules" aria-controls="sys-track">${icon('chevronRight', 18)}</button></span></div></div>
      <div class="sys-carousel" id="sys-carousel">
        <div class="sys-track" id="sys-track" role="region" aria-labelledby="sys-heading" tabindex="0">${trackItems()}</div>
      </div>
      <div class="sys-dots" id="sys-dots" hidden></div>
      <div class="sys-compact" id="sys-compact" role="region" aria-labelledby="sys-heading">${compactItems()}</div>
    </section>
    ${L.tools.length ? html`<section class="hub-wrap sys-section int-section tool-section${compactCls()}" id="tool-section" aria-labelledby="tool-heading">
      <div class="card-head"><h2 id="tool-heading">${icon('toggles')} Tools</h2><span class="muted small">${toolsLine()}</span></div>
      <div class="int-grid" id="tool-grid">${L.tools.map(toolCard)}</div>
      <div class="sys-compact" id="tool-compact">${L.tools.map(toolMini)}</div>
    </section>` : ''}`;
  };
  // What the Tools row holds, in words (QA HL-20: "PDF Studio and other tools" with PDF Studio alone).
  const toolsLine = () => {
    const names = L.tools.map((t) => t.short || t.name);
    const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    return L.tools.every((t) => TOOLS.some((x) => x.id === t.id)) ? `${list}, whatever your module` : list;
  };
  // An account kept to some modules (Event staff) whose modules are all off: name them (QA HU-06).
  const offForYou = () => (confinedTo(u) || []).filter((id) => !moduleOn(id)).map((id) => MODULES.find((m) => m.id === id)?.name).filter(Boolean);
  const offCount = () => MODULES.filter((m) => m.status === 'live' && !moduleOn(m.id)).length;

  // The page: drawn at once (QA HL-03), and drawn again only if the modules or access changed.
  let refresh = () => {};
  let formsReady = Promise.resolve();
  const paint = () => {
    mount(el, html`
    <section class="today-line" id="today-line" aria-label="Today">${todayLine(u, data.entries, dueNow(), pendingBand())}</section>
    ${modulesSection()}
    ${panelAccess()
      ? html`<section class="hub-wrap admin-section" id="admin-section" aria-labelledby="admin-heading">
          <div class="card-head"><h2 id="admin-heading">${icon('settings')} Administration</h2></div>
          <a class="admin-panel-card" href="#/admin/dashboard" data-module="admin">
            <span class="ic-box">${glyph('shield-check', 26)}</span>
            <span class="grow"><strong>Admin panel</strong><small>Users and roles, modules, the Settings center, branding, sign-in security, records and backups${offCount() ? ` · ${offCount()} module${offCount() === 1 ? '' : 's'} off` : ''}</small></span>
            <span class="sys-open" aria-hidden="true"><span class="open-word">Open</span> ${icon('chevronRight', 16)}</span>
          </a>
          <div class="admin-tiles" id="admin-tiles">${adminTiles()}</div>
        </section>`
      : ''}
    <section class="hub-wrap sys-section forms-section${compactCls()}" id="forms-section" aria-labelledby="forms-heading" hidden></section>
    ${roadmap()}
    <footer class="hub-foot"><div class="hub-wrap">
      <span class="core-foot"><img class="on-light" src="/img/core-mark-brand.svg" alt="" /><img class="on-dark" src="/img/core-mark.svg" alt="" /> CORE · ERP by Lancaster</span>
      <span>© ${new Date().getFullYear()} ${ctx.settings.companyName}</span>
    </div></footer>`);
    const wrap = el.querySelector('#sys-carousel');
    refresh = wrap ? modulesCarousel(wrap) : () => {};
    // Company-wide forms (Document circulation, 0.70), once they load; hidden when there are none.
    // Their height last time is kept for them meanwhile, at the same width and view (QA HL-19).
    const forms = el.querySelector('#forms-section');
    const f = data.shape?.forms;
    if (f?.h && f.view === view && Math.abs(f.w - window.innerWidth) < 40) {
      forms.hidden = false;
      forms.style.minHeight = `${f.h}px`;
      forms.setAttribute('aria-busy', 'true');
    }
    formsReady = homeForms(forms).finally(() => {
      if (!forms.isConnected) return;
      forms.style.minHeight = '';
      forms.removeAttribute('aria-busy');
      if (!forms.childElementCount) forms.hidden = true;
      keepShape({ forms: { view, w: window.innerWidth, h: forms.hidden ? 0 : forms.offsetHeight } });
    });
  };
  const dueNow = () => data.due;
  // While the counts load: as many link places as last time (the first time, one for an approver's
  // requests and one for project tasks), and the note about a missed clock-out if there was one.
  const pendingBand = () => {
    if (data.dueLoaded) return null;
    const s = data.shape;
    if (s) return { links: s.links || 0, missed: Boolean(s.missed) && keepsAttendance() };
    return { links: Math.min(3, (u.isApprover && mayUseModule('hr') ? 1 : 0) + (can('pm.view') || u.inProjects ? 1 : 0)), missed: false };
  };

  // The figures and counts, into the page as it is (the focus stays where it was).
  const fill = () => {
    const focusedPin = document.activeElement?.closest?.('[data-pin]')?.dataset.pin;
    const focusedModule = !focusedPin && document.activeElement?.closest?.('[data-module], [data-tool]');
    const track = el.querySelector('#sys-track');
    if (track) {
      mount(track, trackItems());
      mount(el.querySelector('#sys-compact'), compactItems());
      refresh();
    }
    if (el.querySelector('#tool-grid')) {
      mount(el.querySelector('#tool-grid'), html`${L.tools.map(toolCard)}`);
      mount(el.querySelector('#tool-compact'), html`${L.tools.map(toolMini)}`);
    }
    const tiles = el.querySelector('#admin-tiles');
    if (tiles) mount(tiles, html`${adminTiles()}`);
    if (focusedPin) el.querySelector(`[data-pin="${focusedPin}"]`)?.focus({ preventScroll: true });
    else if (focusedModule && !focusedModule.isConnected) {
      const key = focusedModule.dataset.module ? `[data-module="${focusedModule.dataset.module}"]` : `[data-tool="${focusedModule.dataset.tool}"]`;
      // Each container with the key (0.90 bug hunt: ".sys-track, .int-grid KEY" matched the track itself).
      const again = el.querySelector(view === 'compact' ? `.sys-compact ${key}` : `.sys-track ${key}, .int-grid ${key}`);
      (again?.matches('a') ? again : again?.querySelector('a'))?.focus({ preventScroll: true });
    }
  };

  // The Today line: Clock in or out from its button (the same as My Home's), then the band shows the
  // new state; the greeting, the date and the time since clocking in keep up while the page is open.
  let busy = false;
  const band = () => el.querySelector('#today-line');
  const stateOf = () => (data.entries && data.entries !== LOAD_FAILED ? attendanceToday(data.entries) : null);
  let drawn = '';
  const drawBand = (focus) => {
    // What had the focus in the band keeps it, when it is there again (the line is drawn again as
    // its parts arrive: 0.93).
    const a = document.activeElement;
    const kept = !focus && band().contains(a) ? (a.dataset?.due ? `[data-due="${a.dataset.due}"]` : a.id ? `#${a.id}` : null) : null;
    mount(band(), todayLine(u, data.entries, dueNow(), pendingBand()));
    drawn = JSON.stringify([stateOf()?.state, stateOf()?.canIn, Boolean(stateOf()?.missed)]);
    if (focus) (band().querySelector('#today-clock-btn') || band().querySelector('#today-clock'))?.focus({ preventScroll: true });
    else if (kept) band().querySelector(kept)?.focus({ preventScroll: true });
  };
  // The Today line's counts, into it as soon as they are in (not while Clock in or out is working:
  // the band is drawn again when that ends).
  const loadDue = async (fetchOnce) => {
    const due = await dueCounts(fetchOnce);
    if (!live()) return;
    Object.assign(data, { due, dueLoaded: true });
    if (!busy) drawBand(false);
    keepShape({ links: dueLinks(due).length });
  };

  // This drawing of the home (a later visit draws its own; this one then stops filling).
  const token = {};
  el.homeToken = token;
  const live = () => el.isConnected && el.homeToken === token;
  let tick = 0;
  paint();
  wire();
  // A link followed from the home: where to come back to (capture: before the page changes).
  el.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]');
    // Not a link opened in another tab or window (0.90 bug hunt): this tab stays on the home.
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    if (a && el.contains(a) && !e.defaultPrevented) rememberReturn(el, a);
  }, true);
  const back = returning();
  back.restore();
  // Then what needs the server. Each request is asked once for this drawing of the home, and given up
  // after a while (QA HU-1); the Today line fills in from its own (the attendance, the counts of what is
  // due), the cards when their figures are in.
  const asked = new Map();
  const once = (url) => {
    if (!asked.has(url)) asked.set(url, api.get(url, { timeout: FIGURE_WAIT }));
    return asked.get(url);
  };
  if (keepsAttendance()) {
    recentEntries().then((entries) => {
      if (!live()) return;
      data.entries = entries;
      if (!busy) drawBand(false);
      keepShape({ missed: Boolean(stateOf()?.missed) });
    });
  }
  loadDue(once);
  const was = JSON.stringify([ctx.modules, roleOverrides()]);
  const [, loaded, devlogNew, feedbackNew] = await Promise.all([
    inTime(ctx.refreshStatus().catch(() => {})),
    moduleStats(once),
    can('devlog.view') ? inTime(unseenCount()).then((n) => n || 0, () => 0) : 0,
    can('feedback.view') ? once('/api/feedback/summary').then((r) => r.new, () => 0) : 0,
  ]);
  if (!live()) return () => {}; // left before it loaded: no timer
  Object.assign(data, { stats: loaded.stats, lead: loaded.lead, devlogNew, feedbackNew, loaded: true });
  // The CORE home always shows the modules and access as they are now (an administrator may have
  // turned a module off or changed an account type since this page was loaded).
  if (JSON.stringify([ctx.modules, roleOverrides()]) !== was) {
    window.dispatchEvent(new Event('modules:changed'));
    L = pageLists();
    paint();
    wire();
  }
  fill();
  back.restore(true);
  // Only while this drawing of the home is on screen (0.90 bug hunt: the forms could settle on the next page).
  formsReady.then(() => {
    if (live()) back.restore(true);
  });
  keepShape({ figs: Object.fromEntries(Object.entries(data.stats).map(([id, f]) => [id, f.length])) });

  // Every minute: the words change in place; the band is drawn again only when the day's state
  // changes (past midnight, or a shift left open too long), and not while it is being used.
  tick = setInterval(() => {
    if (busy || !band()) return;
    const now = new Date();
    const att = stateOf();
    if (JSON.stringify([att?.state, att?.canIn, Boolean(att?.missed)]) !== drawn && !band().contains(document.activeElement)) return drawBand(false);
    band().querySelector('#today-greeting').textContent = `${greetingAt(now)}, ${greetName(u.name)}`;
    band().querySelector('#today-date').textContent = dateLabel(now);
    if (att && band().querySelector('#today-att')) mount(band().querySelector('#today-att'), attWords(att));
  }, 30000);
  return () => clearInterval(tick);

  // The page's controls (again after it is drawn again).
  function wire() {
    band().addEventListener('click', async (e) => {
      // The counts of what is due, asked again (QA HU-2).
      const recount = e.target.closest('#today-due-retry');
      if (recount && !busy) {
        busy = true;
        recount.disabled = true;
        try {
          await loadDue((url) => api.get(url, { timeout: FIGURE_WAIT }));
        } finally {
          busy = false;
        }
        drawBand(false);
        // Where it was, or the first link; nothing due now: the greeting holds the place.
        const next = band().querySelector('#today-due-retry') || band().querySelector('#today-due a') || band().querySelector('#today-greeting');
        if (next.id === 'today-greeting') next.setAttribute('tabindex', '-1');
        next.focus({ preventScroll: true });
        return;
      }
      const btn = e.target.closest('#today-clock-btn');
      if (!btn || busy) return;
      busy = true;
      // The focus comes back to the band's button after it is drawn again (QA HU-02: it fell to the
      // top of the page, because the button is disabled while it works).
      const hadFocus = band().contains(document.activeElement) || document.activeElement === document.body;
      try {
        if (btn.dataset.action === 'retry') {
          btn.disabled = true;
          data.entries = await recentEntries();
          drawBand(hadFocus);
          return;
        }
        await clockFromButton(btn, btn.dataset.action);
        // Read again whatever happened: a refusal from a page left open (clocked in on another
        // device) shows the day as it is (QA HU-11).
        const again = await recentEntries();
        if (again !== LOAD_FAILED) data.entries = again || data.entries;
        drawBand(hadFocus);
      } finally {
        busy = false;
      }
    });
    // Opened or folded by the person (not the page being drawn): kept (QA HU-11).
    el.querySelector('#roadmap')?.addEventListener('toggle', (e) => {
      if (e.target.open === roadmapOpen) return;
      roadmapOpen = e.target.open;
      try {
        localStorage.setItem(ROADMAP_KEY, roadmapOpen ? 'open' : 'closed');
      } catch {}
    });
    el.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
      view = b.dataset.view;
      try {
        localStorage.setItem(VIEW_KEY, view);
      } catch {}
      el.querySelectorAll('.sys-section').forEach((sec) => sec.classList.toggle('compact', view === 'compact'));
      el.querySelectorAll('[data-view]').forEach((x) => {
        x.classList.toggle('active', x.dataset.view === view);
        x.setAttribute('aria-pressed', String(x.dataset.view === view));
      });
      if (view === 'cards') refresh();
    }));
    // Pin or unpin: saved on the account (so it follows you to other devices), then the row is
    // redrawn in its new order with the focus kept on the same star.
    const onPin = async (e) => {
      const btn = e.target.closest('[data-pin]');
      if (!btn) return;
      e.preventDefault();
      const id = btn.dataset.pin;
      const was = pinned();
      const next = was.includes(id) ? was.filter((x) => x !== id) : [...was, id];
      btn.disabled = true;
      try {
        const r = await api.put('/api/me/favorite-modules', { modules: next });
        ctx.user.favoriteModules = r.favoriteModules;
        window.dispatchEvent(new Event('modules:changed')); // the modules menu puts pinned ones first too
      } catch (err) {
        btn.disabled = false;
        btn.focus({ preventScroll: true });
        toast(err instanceof TypeError || !err.message ? 'Could not save your pinned modules. Check your connection and try again.' : err.message, 'error');
        return;
      }
      const track = el.querySelector('#sys-track');
      const compact = el.querySelector('#sys-compact');
      mount(track, trackItems());
      mount(compact, compactItems());
      track.scrollTo({ left: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      refresh();
      (view === 'compact' ? compact : track).querySelector(`[data-pin="${id}"]`)?.focus({ preventScroll: true });
      const name = MODULES.find((m) => m.id === id)?.name || id;
      toast(next.includes(id) ? `${name} is pinned: it comes first on your CORE home.` : `${name} is no longer pinned.`);
    };
    el.querySelector('#sys-track')?.addEventListener('click', onPin);
    el.querySelector('#sys-compact')?.addEventListener('click', onPin);
  }
}

// "Your modules" as a carousel (public/js/carousel.js, shared with the home's Forms & downloads).
function modulesCarousel(wrap) {
  return carousel({
    wrap, track: wrap.querySelector('#sys-track'), arrows: wrap.closest('section').querySelector('.sys-arrows'),
    prev: document.getElementById('sys-prev'), next: document.getElementById('sys-next'), dots: document.getElementById('sys-dots'), label: 'Modules',
  });
}

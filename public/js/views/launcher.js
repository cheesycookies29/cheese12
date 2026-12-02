// CORE home: the first page after sign-in. The Today line (greeting, attendance and what is due),
// the modules this account can open (with a few live figures), the roadmap, and administration
// shortcuts.
import { api } from '../api.js';
import { ctx, can, mayUseModule, moduleOn, panelAccess, shown, leaveName } from '../state.js';
import { greetingAt, dateLabel, attendanceToday, attendanceText, dueLinks } from '/shared/home-today.js';
import { clockFromButton } from '../clock.js';
import { MODULES, MODULE_TOOLS, INTEGRATIONS, TOOLS } from '../modules.js';
import { roleOverrides } from '/shared/roles.js';
import { unseenCount } from './devlog.js';
import { html, mount, toast } from '../ui.js';
import { icon, glyph } from '../icons.js';
import { homeForms } from './forms.js';
import { carousel } from '../carousel.js';

// A few live figures per module, only from data this user may see (none from a module turned off).
async function moduleStats() {
  const MOD = [[/^\/api\/(employees|requests)/, 'hr'], [/^\/api\/(assets|inventory|asset-reports|me\/assets)/, 'assets'], [/^\/api\/helpdesk/, 'helpdesk'], [/^\/api\/crm/, 'crm'], [/^\/api\/pm/, 'projects'], [/^\/api\/docs/, 'documents'], [/^\/api\/customapp/, 'customapp']];
  const get = (url) => (mayUseModule(MOD.find(([re]) => re.test(url))?.[1]) ? api.get(url).catch(() => null) : null);
  const [employees, requests, assets, inventory, mine, reports, desk, myTickets, crm, pm, myDocs, received, events] = await Promise.all([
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
  ]);
  const hr = [];
  if (employees) hr.push(`${employees.filter((e) => e.status === 'Active').length} active employees`);
  if (requests?.pending) hr.push(`${requests.pending} pending request${requests.pending === 1 ? '' : 's'}`);
  const assetsOut = [];
  if (assets) assetsOut.push(`${assets.filter((a) => a.status !== 'retired' && a.status !== 'lost').length} assets`, `${assets.filter((a) => a.status === 'assigned').length} assigned`);
  const low = inventory?.filter((i) => i.quantity <= i.reorderLevel).length;
  if (low) assetsOut.push(`${low} low stock`);
  if (reports?.active) assetsOut.push(`${reports.active} open problem report${reports.active === 1 ? '' : 's'}`);
  if (mine) assetsOut.push(`${mine.assets.length} item${mine.assets.length === 1 ? '' : 's'} assigned to you`);
  const helpdesk = [];
  if (desk) helpdesk.push(`${desk.open} open ticket${desk.open === 1 ? '' : 's'}`, ...(desk.awaiting ? [`${desk.awaiting} awaiting reply`] : []), ...(desk.overdue ? [`${desk.overdue} overdue`] : []));
  const myOpen = myTickets?.filter((t) => !['resolved', 'closed'].includes(t.status)).length;
  if (myOpen) helpdesk.push(`${myOpen} open ticket${myOpen === 1 ? '' : 's'} of yours`);
  const sales = [];
  const peso = (n) => (n >= 1e6 ? `₱${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M` : `₱${Math.round(n / 1000)}K`);
  if (crm) {
    sales.push(`${peso(crm.openValue)} open pipeline in ${crm.openCount} deal${crm.openCount === 1 ? '' : 's'}`);
    if (crm.bids.length) sales.push(`${crm.bids.length} bid${crm.bids.length === 1 ? '' : 's'} being prepared`);
    if (crm.myTasks.length) sales.push(`${crm.myTasks.length} task${crm.myTasks.length === 1 ? '' : 's'} due for you`);
    if (crm.newLeads) sales.push(`${crm.newLeads} new lead${crm.newLeads === 1 ? '' : 's'}`);
  }
  const projects = [];
  if (pm) {
    const n = pm.counts.open;
    projects.push(`${n} open project${n === 1 ? '' : 's'}`);
    if (pm.counts.amber + pm.counts.red) projects.push(`${pm.counts.amber + pm.counts.red} at risk or off track`);
    if (pm.counts.myOpen) projects.push(`${pm.counts.myOpen} task${pm.counts.myOpen === 1 ? '' : 's'} of yours${pm.counts.myOverdue ? `, ${pm.counts.myOverdue} overdue` : ''}`);
  }
  // Documents (0.67): your own, and files received through your upload links waiting for review.
  const documents = [];
  if (myDocs) documents.push(`${myDocs.documents.length} document${myDocs.documents.length === 1 ? '' : 's'} of yours`);
  if (received?.documents.length) documents.push(`${received.documents.length} received file${received.documents.length === 1 ? '' : 's'} to review`);
  // CUSTOM APP (0.71): the events this account is part of.
  const customapp = [];
  if (events?.events.length) customapp.push(`${events.events.length} event${events.events.length === 1 ? '' : 's'}`, ...events.events.filter((e) => e.status === 'live').map((e) => `${e.name}: ${e.counts.checkedIn} checked in`));
  // The Today line's links (0.80): your project tasks, and your tickets waiting on your reply.
  const due = { myOpen: pm?.counts.myOpen || 0, myOverdue: pm?.counts.myOverdue || 0, ticketReplies: myTickets?.filter((t) => t.status === 'pending').length || 0 };
  return { stats: { hr, assets: assetsOut, helpdesk, crm: sales, projects, documents, customapp }, due };
}

// The Today line keeps attendance for accounts linked to an employee (My Home's clock: self-service
// is HR's, so it follows that module).
const keepsAttendance = () => can('self') && Boolean(ctx.user.employeeId) && mayUseModule('hr');
// The employee's own records of the last few weeks: today's, and one left open (not clocked out).
const recentEntries = () => {
  const from = new Date(Date.now() - 35 * 86400000).toISOString().slice(0, 10);
  return api.get(`/api/me/time-entries?from=${from}`).catch(() => null);
};

// The attendance in words, with its time in bold ("In since **8:42 AM** · 3 h 10 min").
const attWords = (att) => {
  const [before, time, after] = attendanceText(att, { leaveName }).split(/(\d{1,2}:\d{2} [AP]M)/);
  return time ? html`${before}<b>${time}</b>${after}` : before;
};

// The Today line (0.80), in place of the banner: one band with the greeting and the date (Philippine
// time), the attendance with its Clock in or Clock out button, and up to three links to what is due.
function todayLine(u, entries, due) {
  const now = new Date();
  const att = entries ? attendanceToday(entries, now) : null;
  const links = dueLinks(due);
  const LINK_ICON = { approvals: 'checkCircle', tasks: 'task', tickets: 'ticket' };
  const clockBtn = att?.canOut
    ? html`<button type="button" class="btn today-btn" id="today-clock-btn" data-action="out">${icon('clock', 16)} Clock out</button>`
    : att?.canIn ? html`<button type="button" class="btn primary today-btn" id="today-clock-btn" data-action="in">${icon('clock', 16)} Clock in</button>` : '';
  return html`<div class="hub-wrap today-row">
      ${ctx.brand?.logo ? html`<img class="today-logo" src="${ctx.brand.logo}" alt="${ctx.settings.companyName}" />` : ''}
      <div class="today-hello"><h1 id="today-greeting">${greetingAt(now)}, ${u.name.split(' ')[0]}</h1><p id="today-date">${dateLabel(now)}</p></div>
      ${att ? html`<div class="today-clock" id="today-clock" data-state="${att.state}" tabindex="-1"><span class="today-dot" aria-hidden="true"></span><span class="today-att" id="today-att">${attWords(att)}</span>${clockBtn}</div>` : ''}
      ${links.length ? html`<nav class="today-due" id="today-due" aria-label="Due for you">${links.map((l) => html`<a class="today-link${l.late ? ' late' : ''}" href="${l.href}" data-due="${l.id}" title="${l.title}" aria-label="${l.label}: ${l.title}">${icon(LINK_ICON[l.id], 16)}<span>${l.label}</span> <b>${l.count}</b></a>`)}</nav>` : ''}
    </div>`;
}

export async function launcherView(el) {
  // The CORE home always shows the modules and access as they are now (an administrator may have
  // turned a module off or changed an account type since this page was loaded).
  const was = JSON.stringify([ctx.modules, roleOverrides()]);
  await ctx.refreshStatus().catch(() => {});
  if (JSON.stringify([ctx.modules, roleOverrides()]) !== was) window.dispatchEvent(new Event('modules:changed'));
  const u = ctx.user;
  const [{ stats, due }, approvals, entries, devlogNew, feedbackNew] = await Promise.all([
    moduleStats(),
    // Requests waiting for this person's decision (the Approval Center, HR's).
    ctx.user.isApprover && mayUseModule('hr') ? api.get('/api/approvals/summary').catch(() => null) : null,
    keepsAttendance() ? recentEntries() : null,
    can('devlog.view') ? unseenCount().catch(() => 0) : 0,
    can('feedback.view') ? api.get('/api/feedback/summary').then((r) => r.new).catch(() => 0) : 0,
  ]);
  // A module the company turned off is gone, except for administrators, who see it marked Off.
  const live = MODULES.filter((m) => m.status === 'live' && m.section !== 'tools' && mayUseModule(m.id));
  // Coming soon: unless an administrator hid it (0.63).
  const soon = MODULES.filter((m) => m.status !== 'live' && shown(m.id));
  const integrations = INTEGRATIONS.filter((i) => shown(i.id));
  // Tools (0.64): off for the company, only administrators see them (marked Off).
  // and the modules shown as tools (Corp Comm YEP tool, 0.75.2), for those who can open them.
  const tools = [...TOOLS.filter((t) => mayUseModule(t.id)),
    ...MODULE_TOOLS.filter((m) => mayUseModule(m.id) && ctx.moduleHome(m.id)).map((m) => ({ ...m, home: ctx.moduleHome(m.id) }))];
  const open = live.filter((m) => ctx.moduleHome(m.id)).length;
  const dueNow = { ...due, approvals: approvals?.pending || 0 };

  const card = (m) => {
    const home = ctx.moduleHome(m.id);
    const figures = stats[m.id] || [];
    const off = !moduleOn(m.id);
    const top = html`<span class="sys-top"><span class="sys-ic">${glyph(m.glyph, 26)}</span>${off ? html`<span class="badge gray" title="Turned off for the company: only administrators see it">${icon('lock', 12)} Off</span>` : html`<span class="sys-code">${m.code}</span>`}</span>`;
    return home
      ? html`<a class="sys-card" href="#${home}" data-module="${m.id}">
          ${top}
          <strong class="sys-name" style="font-size:20px">${m.name}</strong>
          <p>${m.description}</p>
          ${off ? html`<ul class="sys-figs"><li>Off for the company. Only administrators see it; turn it on under Admin panel → Modules.</li></ul>` : figures.length ? html`<ul class="sys-figs">${figures.map((f) => html`<li>${f}</li>`)}</ul>` : ''}
          <span class="sys-open">Open ${m.name} ${icon('chevronRight', 16)}</span>
        </a>`
      : html`<div class="sys-card locked" data-module="${m.id}" aria-disabled="true">
          ${top}
          <strong class="sys-name" style="font-size:20px">${m.name}</strong>
          <p>${m.description}</p>
          <span class="sys-open">${icon('lock', 14)} No access · ask your administrator</span>
        </div>`;
  };
  // A module still in development: greyed out at the end of the row, as on the ATLAS home.
  // C-suite (accent: gold) has a gold accent: the executive module.
  const soonCard = (m) => html`<div class="sys-card soon${m.accent ? ` accent-${m.accent}` : ''}" data-module="${m.id}" aria-disabled="true" title="${m.name} is coming soon">
      <span class="sys-top"><span class="sys-ic">${glyph(m.glyph, 26)}</span><span class="badge ${m.accent === 'gold' ? 'gold' : 'gray'}">${icon('lock', 12)} Coming soon</span></span>${m.tagline ? html`<span class="sys-tagline">${m.tagline}</span>` : ''}
      <strong class="sys-name" style="font-size:20px">${m.name}</strong>
      <p>${m.description}</p>
      <span class="sys-open">Not available yet</span>
    </div>`;
  // A module this account can open, with its star: pinned ones come first on this page (0.40).
  const pinned = () => (ctx.user.favoriteModules || []).filter((id) => live.some((m) => m.id === id && ctx.moduleHome(id)));
  const slot = (m) => {
    const on = pinned().includes(m.id);
    return html`<div class="sys-slot${on ? ' pinned' : ''}" data-module="${m.id}">${card(m)}
      <button type="button" class="sys-pin" data-pin="${m.id}" aria-pressed="${on ? 'true' : 'false'}" aria-label="${on ? `Unpin ${m.name}` : `Pin ${m.name} to the front`}" title="${on ? 'Pinned to the front: click to unpin' : 'Pin to the front'}">${icon('star', 18)}</button></div>`;
  };
  // Pinned modules first (in the order pinned), then the others this account can open, then locked
  // ones, then the roadmap.
  const ordered = () => {
    const openable = live.filter((m) => ctx.moduleHome(m.id));
    const first = pinned().map((id) => openable.find((m) => m.id === id));
    return [...first, ...openable.filter((m) => !first.includes(m)), ...live.filter((m) => !ctx.moduleHome(m.id))];
  };
  const trackItems = () => html`${ordered().map((m) => (ctx.moduleHome(m.id) ? slot(m) : card(m)))}${soon.map(soonCard)}`;

  // The compact view (0.46): every module at once as a small tile in a grid, in the same order,
  // with the same star; the first live figure (or what the module is) under its name. The tile shows
  // the module's short name (as the modules menu does) on one line, so every tile is the same height
  // (QA 0.68.1: full names wrapped and made their whole row taller); the full name is in its title.
  const mini = (m) => {
    const home = ctx.moduleHome(m.id);
    const on = pinned().includes(m.id);
    const soonOne = m.status !== 'live';
    const off = !soonOne && !moduleOn(m.id);
    const sub = soonOne ? 'Coming soon' : !home ? 'No access' : off ? 'Off for the company' : (stats[m.id] || [])[0] || m.tagline;
    const cls = `sys-mini${soonOne ? ' soon' : !home ? ' locked' : ''}${m.accent ? ` accent-${m.accent}` : ''}`;
    const inner = html`<span class="sys-ic">${glyph(m.glyph, 20)}</span><span class="grow"><strong>${m.short || m.name}</strong><small>${soonOne || !home ? html`${icon('lock', 11)} ` : ''}${sub}</small></span>`;
    if (!home) return html`<div class="${cls}" data-module="${m.id}" aria-disabled="true" title="${m.name}: ${soonOne ? 'coming soon' : 'no access, ask your administrator'}">${inner}</div>`;
    return html`<div class="sys-mini-slot${on ? ' pinned' : ''}" data-module="${m.id}"><a class="${cls}" href="#${home}" title="Open ${m.name}">${inner}</a>
      <button type="button" class="sys-pin" data-pin="${m.id}" aria-pressed="${on ? 'true' : 'false'}" aria-label="${on ? `Unpin ${m.name}` : `Pin ${m.name} to the front`}" title="${on ? 'Pinned to the front: click to unpin' : 'Pin to the front'}">${icon('star', 16)}</button></div>`;
  };
  const compactItems = () => html`${ordered().map(mini)}${soon.map(mini)}`;
  // Integrations (0.49): the services CORE will connect to, under Your modules, as cards (or tiles
  // in the compact view) coming soon, like the modules on the roadmap. Nothing to open yet.
  // Each card shows the link to come: CORE's mark, a dashed wire with a dot travelling along it, and
  // the service's icon; then what it will bring, as chips (which say what the tag line says on the
  // compact tile). In the company's colours, like the modules (0.78; each had its own before, 0.50).
  const intCard = (i) => html`<div class="sys-card soon int-card" data-integration="${i.id}" aria-disabled="true" title="${i.name} is coming soon">
      <span class="sys-top"><span class="int-link" aria-hidden="true"><span class="int-core"><img class="on-light" src="/img/core-mark-brand.svg" alt="" /><img class="on-dark" src="/img/core-mark.svg" alt="" /></span><span class="int-wire"><span class="int-dot"></span></span><span class="sys-ic">${glyph(i.glyph, 22)}</span></span><span class="badge int-badge">${icon('lock', 12)} Coming soon</span></span>
      <strong class="sys-name" style="font-size:20px">${i.name}</strong>
      <p>${i.description}</p>
      <ul class="int-feats" aria-label="What it will bring">${i.features.map((f) => html`<li>${f}</li>`)}</ul>
      <span class="sys-open">${icon('clock', 14)} Not available yet</span>
    </div>`;
  const intMini = (i) => html`<div class="sys-mini soon int-mini" data-integration="${i.id}" aria-disabled="true" title="${i.name}: coming soon"><span class="sys-ic">${glyph(i.glyph, 20)}</span><span class="grow"><strong>${i.name}</strong><small>${icon('lock', 11)} Coming soon</small></span></div>`;
  // Tools (0.64): work anyone can do, whatever their module (PDF Studio), as cards like the
  // integrations', but they open.
  const toolCard = (t) => html`<a class="sys-card int-card tool-card" href="#${t.home}" data-tool="${t.id}">
      <span class="sys-top"><span class="sys-ic">${glyph(t.glyph, 24)}</span>${moduleOn(t.id) ? html`<span class="badge int-badge">${t.code}</span>` : html`<span class="badge gray" title="Turned off for the company: only administrators see it">${icon('lock', 12)} Off</span>`}</span>
      <strong class="sys-name" style="font-size:20px">${t.name}</strong>
      <p>${t.description}</p>
      <ul class="int-feats" aria-label="What it does">${t.features.map((f) => html`<li>${f}</li>`)}</ul>
      <span class="sys-open">Open ${t.name} ${icon('chevronRight', 16)}</span>
    </a>`;
  const toolMini = (t) => html`<a class="sys-mini int-mini tool-mini" href="#${t.home}" data-tool="${t.id}"><span class="sys-ic">${glyph(t.glyph, 20)}</span><span class="grow"><strong>${t.short || t.name}</strong><small>${moduleOn(t.id) ? t.tagline : 'Off for the company'}</small></span></a>`;
  // Cards (the sliding row) or Compact (all at once): kept in this browser, like the theme. Until
  // someone chooses, every screen starts in Compact (0.75.4; before, only phones did).
  const VIEW_KEY = 'core-home-view';
  let view = 'compact';
  try {
    const chosen = localStorage.getItem(VIEW_KEY);
    if (chosen === 'compact' || chosen === 'cards') view = chosen;
  } catch {}
  const viewSwitch = () => html`<div class="seg-btns sys-view" role="group" aria-label="How to show the modules">${[['cards', 'Cards'], ['compact', 'Compact']].map(([k, label]) => html`<button type="button" data-view="${k}" class="${view === k ? 'active' : ''}" aria-pressed="${view === k ? 'true' : 'false'}" title="${k === 'compact' ? 'Every module at once, in a grid' : 'Large cards with live figures, in a sliding row'}">${label}</button>`)}</div>`;

  // Administration: the Admin panel first, then shortcuts to the pages used most, each with its picture
  // (Phosphor duotone, as the modules'; Users & Access has its own since 0.78, no longer HR's).
  const admin = [
    can('users.manage') && ['/admin/users', 'user-gear', 'Users & Access', 'Accounts, sign-in and 2-step'],
    can('settings.center') && ['/admin/config', 'magnifying-glass', 'Settings center', 'Every setting, its history and undo'],
    can('devlog.view') && ['/admin/devlog', 'code', 'Dev log', 'What changed in each release', devlogNew],
    can('feedback.view') && ['/admin/feedback', 'chat-circle-text', 'Feedback inbox', 'What users are telling you', feedbackNew],
  ].filter(Boolean);
  const offCount = MODULES.filter((m) => m.status === 'live' && !moduleOn(m.id)).length;

  mount(el, html`
    <section class="today-line" id="today-line" aria-labelledby="today-greeting">${todayLine(u, entries, dueNow)}</section>

    <section class="hub-wrap sys-section${view === 'compact' ? ' compact' : ''}" id="sys-section">
      <div class="card-head"><h2 id="sys-heading">${icon('grid')} Your modules</h2>
        <div class="sys-nav"><span class="muted small sys-count">${open} of ${live.length} available to you${soon.length ? ` · ${soon.length} coming soon` : ''}</span>${viewSwitch()}
          <span class="sys-arrows" hidden><button type="button" class="icon-btn" id="sys-prev" aria-label="Previous modules" aria-controls="sys-track">${icon('chevronLeft', 18)}</button><button type="button" class="icon-btn" id="sys-next" aria-label="More modules" aria-controls="sys-track">${icon('chevronRight', 18)}</button></span></div></div>
      <div class="sys-carousel" id="sys-carousel">
        <div class="sys-track" id="sys-track" role="region" aria-labelledby="sys-heading" tabindex="0">${trackItems()}</div>
      </div>
      <div class="sys-dots" id="sys-dots" hidden></div>
      <div class="sys-compact" id="sys-compact" role="region" aria-labelledby="sys-heading">${compactItems()}</div>
    </section>

    ${integrations.length ? html`<section class="hub-wrap sys-section int-section${view === 'compact' ? ' compact' : ''}" id="int-section" aria-labelledby="int-heading">
      <div class="card-head"><h2 id="int-heading">${icon('link')} Integrations</h2><span class="muted small">Services CORE will connect to · ${integrations.length} coming soon</span></div>
      <div class="int-grid">${integrations.map(intCard)}</div>
      <div class="sys-compact">${integrations.map(intMini)}</div>
    </section>` : ''}

    ${tools.length ? html`<section class="hub-wrap sys-section int-section tool-section${view === 'compact' ? ' compact' : ''}" id="tool-section" aria-labelledby="tool-heading">
      <div class="card-head"><h2 id="tool-heading">${icon('toggles')} Tools</h2><span class="muted small">Work that is not a module of its own</span></div>
      <div class="int-grid">${tools.map(toolCard)}</div>
      <div class="sys-compact">${tools.map(toolMini)}</div>
    </section>` : ''}

    <section class="hub-wrap forms-section" id="forms-section" aria-labelledby="forms-heading" hidden></section>

    ${panelAccess()
      ? html`<section class="hub-wrap">
          <div class="card-head"><h2>${icon('settings')} Administration</h2><span class="muted small">Applies to every module</span></div>
          <a class="admin-panel-card" href="#/admin/dashboard" data-module="admin">
            <span class="ic-box">${glyph('shield-check', 26)}</span>
            <span class="grow"><strong>Admin panel</strong><small>Users and roles, modules, the Settings center, branding, sign-in security, records and backups${offCount ? ` · ${offCount} module${offCount === 1 ? '' : 's'} off` : ''}</small></span>
            <span class="sys-open">Open ${icon('chevronRight', 16)}</span>
          </a>
          ${admin.length ? html`<div class="admin-tiles">${admin.map(([href, ic, title, sub, count]) => html`<a class="admin-tile" href="#${href}"><span class="ic-box">${glyph(ic, 20)}</span><span class="grow"><strong>${title}</strong><small>${sub}</small></span>${count ? html`<span class="count">${count} new</span>` : icon('chevronRight', 16)}</a>`)}</div>` : ''}
        </section>`
      : ''}

    <footer class="hub-foot"><div class="hub-wrap">
      <span class="core-foot"><img src="/img/core-mark-brand.svg" alt="" /> CORE · ERP by Lancaster</span>
      <span>© ${new Date().getFullYear()} ${ctx.settings.companyName}</span>
    </div></footer>`);
  const refresh = modulesCarousel(el.querySelector('#sys-carousel'));
  // The Today line: Clock in or out from its button (the same as My Home's), then the band shows the
  // new state; the greeting, the date and the time since clocking in keep up while the page is open.
  const band = el.querySelector('#today-line');
  let latest = entries;
  let busy = false;
  const stateOf = () => (latest ? attendanceToday(latest) : null);
  let drawn = JSON.stringify([stateOf()?.state, stateOf()?.canIn]);
  const drawBand = () => {
    const focused = band.contains(document.activeElement);
    mount(band, todayLine(u, latest, dueNow));
    drawn = JSON.stringify([stateOf()?.state, stateOf()?.canIn]);
    if (focused) (band.querySelector('#today-clock-btn') || band.querySelector('#today-clock'))?.focus({ preventScroll: true });
  };
  band.addEventListener('click', async (e) => {
    const btn = e.target.closest('#today-clock-btn');
    if (!btn || busy) return;
    busy = true;
    try {
      if (!(await clockFromButton(btn, btn.dataset.action))) return;
      latest = (await recentEntries()) || latest;
      drawBand();
    } finally {
      busy = false;
    }
  });
  // Every minute: the words change in place; the band is drawn again only when the day's state
  // changes (past midnight), and not while it is being used.
  const tick = setInterval(() => {
    if (busy) return;
    const now = new Date();
    const att = stateOf();
    if (JSON.stringify([att?.state, att?.canIn]) !== drawn && !band.contains(document.activeElement)) return drawBand();
    band.querySelector('#today-greeting').textContent = `${greetingAt(now)}, ${u.name.split(' ')[0]}`;
    band.querySelector('#today-date').textContent = dateLabel(now);
    if (att) mount(band.querySelector('#today-att'), attWords(att));
  }, 30000);
  // Company-wide forms (Document circulation, 0.70), once they load; hidden when there are none.
  homeForms(el.querySelector('#forms-section'));

  // Pin or unpin: saved on the account (so it follows you to other devices), then the row is
  // redrawn in its new order with the focus kept on the same star.
  const track = el.querySelector('#sys-track');
  const compact = el.querySelector('#sys-compact');
  const section = el.querySelector('#sys-section');
  el.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
    view = b.dataset.view;
    try {
      localStorage.setItem(VIEW_KEY, view);
    } catch {}
    section.classList.toggle('compact', view === 'compact');
    el.querySelector('#int-section')?.classList.toggle('compact', view === 'compact');
    el.querySelector('#tool-section')?.classList.toggle('compact', view === 'compact');
    el.querySelectorAll('[data-view]').forEach((x) => {
      x.classList.toggle('active', x.dataset.view === view);
      x.setAttribute('aria-pressed', String(x.dataset.view === view));
    });
    if (view === 'cards') refresh();
  }));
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
      toast(err.message || 'Could not save your pinned modules.', 'error');
      return;
    }
    mount(track, trackItems());
    mount(compact, compactItems());
    track.scrollTo({ left: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    refresh();
    (view === 'compact' ? compact : track).querySelector(`[data-pin="${id}"]`)?.focus({ preventScroll: true });
    const name = MODULES.find((m) => m.id === id)?.name || id;
    toast(next.includes(id) ? `${name} is pinned: it comes first on your CORE home.` : `${name} is no longer pinned.`);
  };
  track.addEventListener('click', onPin);
  compact.addEventListener('click', onPin);
  return () => clearInterval(tick);
}

// "Your modules" as a carousel (public/js/carousel.js, shared with the home's Forms & downloads).
function modulesCarousel(wrap) {
  return carousel({
    wrap, track: wrap.querySelector('#sys-track'), arrows: wrap.closest('section').querySelector('.sys-arrows'),
    prev: document.getElementById('sys-prev'), next: document.getElementById('sys-next'), dots: document.getElementById('sys-dots'), label: 'Modules',
  });
}

// The finance offices' home: the day sheet. One white sheet holds what waits for the person in each of their
// offices (cashier, accounting, budget, supply, approving officer), grouped by time; the desk beside and under it
// holds the figures they watch. The server describes the page in words (server/finance-dashboard.js); the pieces
// are drawn by dashboard-parts.js with the shared kit (/js/dash.js). Lines open side sheets whose actions call
// the module's own endpoints.
import { api } from '../../api.js';
import { ctx, pageHead } from '../../shell.js';
import { icon } from '../../icons.js';
import { html, mount, fmtDate, escape, confirmDialog } from '../../ui.js';
import { clickableRows } from '../state.js';
import { dash, head, grid, col, rail, btn, undoLine, wireLayers, redraw, loadingSheet, failedSheet } from '../../dash.js';
import { daySheet, moreSheet, deskBlock, deskBelow, sidePanel } from './dashboard-parts.js';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const clock = (d) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const greeting = (d) => (d.getHours() < 12 ? 'Good morning' : d.getHours() < 18 ? 'Good afternoon' : 'Good evening');

export async function dashboardView(el, _params, query = {}) {
  // While the page reads, and if it cannot be read: the greeting and the sheet stay, with words in it.
  const title = (name) => `${greeting(new Date())}, ${String(name || '').split(/\s+/)[0]}`;
  mount(el, loadingSheet(title(ctx.user?.name), { context: 'Finance' }));
  let res;
  try {
    res = await api.get('/api/finance/dashboard');
  } catch (e) {
    mount(el, failedSheet(title(ctx.user?.name), e.message || '', { context: 'Finance' }));
    return () => {};
  }
  const d = res.day;
  const now = new Date(d.now);
  const first = String(d.who.name || ctx.user?.name || '').split(/\s+/)[0];
  const context = [d.who.role, d.who.campus, `Fiscal year ${res.year}`, `as of ${clock(now)}, ${WEEKDAYS[now.getDay()]} ${now.getDate()} ${MONTHS[now.getMonth()]}`].filter(Boolean).join(' · ');
  const action = d.head ? btn(d.head.label, { href: d.head.href, second: !d.head.primary }) : '';
  mount(el, dash(
    head({ title: `${greeting(new Date())}, ${first}`, context, actions: action }),
    grid(
      col(daySheet(d.sheet), deskBelow(d.below, d.offices.length > 1)),
      d.rail.length ? rail(d.rail.map((b) => deskBlock(b))) : '',
    ),
    d.panels.map(sidePanel),
    (d.sheet.more || []).map((m) => moreSheet(d.sheet, m)),
  ));
  let changed = false;
  const layers = wireLayers(el, {
    query,
    // After an approval or a certification made in a side sheet, the page is drawn again from the server
    // (through the router, so the sidebar's counts follow).
    onClose: () => {
      if (changed) redraw();
    },
  });
  const onAct = (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const p = b.closest('.t-panel');
    const spec = d.panels.find((x) => x.id === p.dataset.layer)?.actions[Number(b.dataset.act)];
    if (spec) act(p, b, spec).then((ok) => { if (ok) changed = true; });
  };
  el.addEventListener('click', onAct);
  return () => {
    el.removeEventListener('click', onAct);
    layers();
  };
}

// An action in a side sheet: one POST to the module's endpoint (its own checks apply). An action that needs a
// reason ("Return with a note") first opens a field for it; the second press sends it. One that changes the
// record at once (Approve…, Certify and obligate…) asks first, naming the document and the amount.
async function act(p, b, spec) {
  if (spec.confirm && !(await askFirst(spec.confirm))) {
    b.focus();
    return false;
  }
  const err = p.querySelector('.t-act-error');
  const ask = p.querySelector('.t-act-ask');
  err.hidden = true;
  const body = { ...(spec.body || {}) };
  if (spec.ask) {
    const field = ask.querySelector('textarea');
    if (ask.hidden || !field || ask.dataset.for !== b.dataset.act) {
      ask.dataset.for = b.dataset.act;
      ask.innerHTML = `<label class="t-ask"><span>${escape(spec.ask.label)}</span><textarea class="t-field" name="${escape(spec.ask.name)}" rows="3" required></textarea></label>`;
      ask.hidden = false;
      b.textContent = 'Send';
      // One primary button: the note being written is now the thing to do.
      p.querySelectorAll('.t-panel-foot .t-btn').forEach((x) => x.classList.toggle('second', x !== b));
      ask.querySelector('textarea').focus();
      return false;
    }
    if (!field.value.trim()) {
      field.setAttribute('aria-invalid', 'true');
      err.textContent = 'Write the note first: it goes back with the document.';
      err.hidden = false;
      field.focus();
      return false;
    }
    body[spec.ask.name] = field.value.trim();
  }
  const buttons = [...p.querySelectorAll('.t-panel-foot button, .t-panel-foot a')];
  buttons.forEach((x) => (x.disabled = true));
  try {
    await api.post(spec.post, body);
  } catch (e) {
    buttons.forEach((x) => (x.disabled = false));
    err.textContent = e.message || 'That did not go through.';
    err.hidden = false;
    return false;
  }
  // No undo: these endpoints have no way back from the dashboard; the record's own screen says what follows.
  const foot = p.querySelector('.t-panel-foot');
  mount(foot, html`${undoLine(`${spec.done} at ${clock(new Date())}.`)}<button type="button" class="t-btn second" data-close>Close</button>`);
  foot.querySelector('[data-close]').focus();
  return true;
}

// The question before a one-tap approval. Esc answers "Cancel" and leaves the side sheet open: the side sheet's
// own Esc (dash.js wireLayers) would close both, so it is kept from seeing that key while the question is open.
function askFirst({ title, text, ok }) {
  const onKey = (e) => {
    if (e.key !== 'Escape' || !document.querySelector('.modal-backdrop')) return;
    e.stopPropagation();
    e.preventDefault();
    [...document.querySelectorAll('.modal-backdrop')].at(-1).querySelector('footer [data-close]')?.click();
  };
  document.addEventListener('keydown', onKey, true);
  return confirmDialog(text, { title, confirmLabel: ok, danger: false }).finally(() => document.removeEventListener('keydown', onKey, true));
}

// Find a document by its number: DV, JEV, ORS/BURS, PR, PO, IAR, RIS, O.R., RCD, LDDAP-ADA, property, or a payee.
export async function findView(el, _p, query) {
  const q = query.q || '';
  const list = q.length >= 2 ? await api.get(`/api/finance/find?q=${encodeURIComponent(q)}`) : [];
  mount(el, html`
    ${pageHead('Find a document', 'Type a number from the paper form (DV, JEV, ORS/BURS, PR, PO, IAR, RIS, O.R., RCD, LDDAP-ADA, property or PAR/ICS no.), a check number, or a payee or supplier\'s name.')}
    <form class="toolbar find-bar" id="f" role="search"><input type="search" name="q" value="${q}" placeholder="e.g. 01-2026-11-0001, 4512031, Bicol Office" aria-label="Document number or name" autofocus /><button class="btn primary">${icon('search', 16)} Find</button></form>
    ${q.length >= 2 ? (list.length ? html`<div class="card"><table class="table"><thead><tr><th>Document</th><th>Number</th><th>Date</th><th>Details</th></tr></thead>
      <tbody>${list.map((r) => html`<tr data-href="${r.href}"><td>${r.kind}</td><td class="nowrap"><a href="#${r.href}"><strong>${r.no}</strong></a></td><td class="nowrap">${r.date ? fmtDate(r.date) : ''}</td><td>${r.text}</td></tr>`)}</tbody></table>
      ${list.length === 60 ? html`<p class="muted small">Showing the 60 most recent matches; type more of the number to narrow it down.</p>` : ''}</div>`
      : html`<div class="card empty">${icon('search', 40)}<h2>Nothing found for “${q}”</h2><p>Check the number, or search by the payee's name.</p></div>`) : ''}`);
  clickableRows(el);
  el.querySelector('#f').onsubmit = (e) => {
    e.preventDefault();
    const v = new FormData(e.target).get('q').trim();
    location.hash = `#/find?q=${encodeURIComponent(v)}`;
  };
}

// The finance offices' home: the day sheet. One white sheet holds what waits for the person in each of their
// offices (cashier, accounting, budget, supply, approving officer), grouped by time; the desk beside and under it
// holds the figures they watch. The server describes the page in words (server/finance-dashboard.js); the pieces
// are drawn by dashboard-parts.js with the shared kit (/js/dash.js). Lines open side sheets whose actions call
// the module's own endpoints.
import { api } from '../../api.js';
import { ctx, pageHead } from '../../shell.js';
import { icon } from '../../icons.js';
import { html, mount, fmtDate, confirmDialog, modal } from '../../ui.js';
import { clickableRows, can, fy } from '../state.js';
import { ROLES } from '/shared/roles.js';
import { dash, head, grid, col, rail, btn, wireLayers, redraw, loadingSheet, failedSheet } from '../../dash.js';
import { daySheet, moreSheet, deskBlock, deskBelow, sidePanel } from './dashboard-parts.js';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const clock = (d) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const greeting = (d) => (d.getHours() < 12 ? 'Good morning' : d.getHours() < 18 ? 'Good afternoon' : 'Good evening');

// The offices a person works in, from their permissions (server/finance-dashboard.js officesOf): the approving
// officer alone has the sheet "Waiting for your approval".
const OFFICES = [['finance.collect', 'finance.disburse'], ['finance.accounts'], ['finance.budget'], ['finance.procure', 'finance.inventory', 'finance.property'], ['finance.approve']];
const onlyApproves = () => {
  const mine = OFFICES.filter((ps) => ps.some(can));
  return mine.length === 1 && mine[0][0] === 'finance.approve';
};

// The result of the last action made in a side sheet: said on the sheet, with the focus on it, once the page is drawn
// again (convention: the sheet closes, the page is redrawn, the result line takes the focus).
let lastDone = '';
// An action refused because the record changed since the page was read (409, finance-expect.js): { layer, text }.
// The page is drawn again, and the side sheet opens again on the record as it is now, the sentence at its head.
let lastStale = null;

// The head of the page, the same while it reads, if it cannot be read, and once it is read: the greeting and the line
// under it (role · campus · fiscal year · as of the time), all from what the browser knows before it asks the server.
function pageTop(now = new Date()) {
  const title = `${greeting(now)}, ${String(ctx.user?.name || '').split(/\s+/)[0]}`;
  const context = [ROLES[ctx.user?.role]?.label, ctx.info?.campusName, `Fiscal year ${fy()}`, `as of ${clock(now)}, ${WEEKDAYS[now.getDay()]} ${now.getDate()} ${MONTHS[now.getMonth()]}`].filter(Boolean).join(' · ');
  return { title, context, sheetTitle: onlyApproves() ? 'Waiting for your approval' : 'Waiting for you' };
}

export async function dashboardView(el, _params, query = {}) {
  const top = pageTop();
  mount(el, loadingSheet(top.title, top));
  let res;
  try {
    res = await api.get('/api/finance/dashboard');
  } catch (e) {
    if (e?.status === 401) throw e; // signed out: the app frame asks to sign in again
    // A plain sentence, never the server's own message: the head stays as it was.
    mount(el, failedSheet(top.title, e?.status ? '' : 'ATLAS could not reach the server', top));
    return () => {};
  }
  const done = lastDone;
  lastDone = '';
  const stale = lastStale;
  lastStale = null;
  const d = res.day;
  const action = d.head ? btn(d.head.label, { href: d.head.href, second: !d.head.primary }) : '';
  mount(el, dash(
    head({ title: top.title, context: top.context, actions: action }),
    grid(
      col(daySheet(d.sheet, done), deskBelow(d.below, d.offices.length > 1)),
      d.rail.length ? rail(d.rail.map((b) => deskBlock(b))) : '',
    ),
    d.panels.map(sidePanel),
    (d.sheet.more || []).map((m) => moreSheet(d.sheet, m)),
  ));
  let changed = false;
  const layers = wireLayers(el, {
    query,
    // After an approval or a certification made in a side sheet, the sheet closes and the page is drawn again
    // from the server (through the router, so the sidebar's counts follow); the result line takes the focus.
    onClose: () => {
      if (changed) {
        changed = false;
        redraw();
      }
    },
  });
  const onAct = (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const p = b.closest('.t-panel');
    const spec = d.panels.find((x) => x.id === p.dataset.layer)?.actions[Number(b.dataset.act)];
    if (spec) {
      act(p, b, spec).then((text) => {
        if (!text) return;
        if (text.stale) lastStale = { layer: p.dataset.layer, text: text.stale };
        else lastDone = text;
        changed = true;
        layers.close();
      });
    }
  };
  el.addEventListener('click', onAct);
  if (stale) showStale(el, layers, stale);
  return () => {
    el.removeEventListener('click', onAct);
    layers();
  };
}

// An action in a side sheet: one POST to the module's endpoint (its own checks apply). It asks first, over the open
// side sheet: one that changes the record at once (Approve…, Certify and obligate…) names the document and the
// amount; one that needs a reason (Return with a note…, Do not approve…) asks for it in the same question. Cancel or
// Esc leaves the side sheet as it was. Resolves to the words of the result, or '' when nothing was done, or
// { stale: sentence } when the endpoint refused because the record is no longer what the side sheet showed: the
// action sends `expect` (the record as the page was read, server/finance-expect.js) and the endpoint checks it.
const bodyOf = (spec, more = {}) => ({ ...(spec.body || {}), ...more, ...(spec.expect ? { expect: spec.expect } : {}) });
const isStale = (e) => e?.status === 409;
async function act(p, b, spec) {
  const err = p.querySelector('.t-act-error');
  err.hidden = true;
  if (spec.ask) return (await askNote(spec)) || (b.focus(), '');
  if (spec.confirm && !(await guardEsc(confirmDialog(spec.confirm.text, { title: spec.confirm.title, confirmLabel: spec.confirm.ok, danger: false })))) {
    b.focus();
    return '';
  }
  const buttons = [...p.querySelectorAll('.t-panel-foot button, .t-panel-foot a')];
  buttons.forEach((x) => (x.disabled = true));
  try {
    const res = await api.post(spec.post, bodyOf(spec));
    return doneWords(spec, res);
  } catch (e) {
    if (isStale(e)) return { stale: e.message };
    buttons.forEach((x) => (x.disabled = false));
    err.textContent = e.message || 'That did not go through.';
    err.hidden = false;
    b.focus();
    return '';
  }
}

// After a refusal because the record changed: the side sheet opens again on the record as the server now gives it,
// the sentence at its head (read out); if the record no longer waits for this person, the sentence stands at the top
// of the sheet, where the result line goes, with the focus on it.
function showStale(el, layers, stale) {
  const p = el.querySelector(`.t-panel[data-layer="${CSS.escape(stale.layer)}"]`);
  if (p && layers.open(stale.layer)) {
    p.querySelector('.t-panel-head').insertAdjacentHTML('beforeend', String(html`<p class="late t-stale" role="alert">${stale.text}</p>`));
    return;
  }
  const head = el.querySelector('#wait-h')?.closest('.t-sheet-head') || el.querySelector('.t-sheet-head');
  if (!head) return;
  head.insertAdjacentHTML('afterend', String(html`<p class="t-say late t-stale" role="alert" tabindex="-1">${stale.text}</p>`));
  el.querySelector('.t-stale').focus();
}

// The result line: "{form} {no}" in it are the document's number as the endpoint gives it back once the record is
// changed (an obligation request is numbered when it is obligated); without them, the words that name it otherwise.
function doneWords(spec, res) {
  let missing = false;
  const text = String(spec.done || '').replace(/\{(\w+)\}/g, (_, k) => (res?.[k] ? String(res[k]) : ((missing = true), '')));
  return missing ? spec.doneElse || text : text;
}

// The question with a note (as the dean's "Return to the teacher…"): the note field, what follows, and the
// endpoint's own error if it refuses. The error under the field is tied to it (aria-describedby).
let noteSeq = 0;
function askNote(spec) {
  const id = `fin-note-${++noteSeq}`;
  return guardEsc(new Promise((resolve) => {
    let done = '';
    const { form } = modal({
      title: spec.ask.title,
      subtitle: spec.ask.text || '',
      submitLabel: spec.ask.ok,
      body: html`<label class="field"><span>${spec.ask.label}</span><textarea name="${spec.ask.name}" rows="3" maxlength="300" required aria-describedby="${id}-err"></textarea></label>`,
      async onSubmit(f) {
        const note = f.querySelector('textarea').value.trim();
        if (!note) throw new Error('Write the note first: it goes back with the document.');
        try {
          await api.post(spec.post, bodyOf(spec, { [spec.ask.name]: note }));
          done = spec.done;
        } catch (e) {
          if (!isStale(e)) throw e; // shown under the note: the endpoint's own refusal
          done = { stale: e.message }; // the question closes; the side sheet shows the record as it is now
        }
        resolve(done);
      },
    });
    form.querySelector('.form-error').id = `${id}-err`;
    const observer = new MutationObserver(() => {
      if (!document.body.contains(form)) {
        observer.disconnect();
        resolve(done);
      }
    });
    observer.observe(document.body, { childList: true });
  })).then(async (text) => {
    if (text) await new Promise((r) => setTimeout(r)); // the dialog closes first, then the side sheet
    return text;
  });
}

// While a question is open over a side sheet, Esc answers the question (Cancel, or "Keep editing" when a note was
// typed) and leaves the side sheet open: the side sheet's own Esc (dash.js wireLayers) would close both.
function guardEsc(promise) {
  const onKey = (e) => {
    if (e.key !== 'Escape' || !document.querySelector('.modal-backdrop')) return;
    e.stopPropagation();
    e.preventDefault();
    [...document.querySelectorAll('.modal-backdrop')].at(-1).querySelector('footer [data-close]')?.click();
  };
  document.addEventListener('keydown', onKey, true);
  return promise.finally(() => document.removeEventListener('keydown', onKey, true));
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

// Dashboards: the day sheet. Markup helpers for css/dashboard.css and the one behaviour every dashboard shares
// (side sheets and popovers). A dashboard is:
//
//   dash(head({ title, context, actions }),
//        grid(sheet({ title: 'Waiting for you', sum }, group('Late', [line({...})]), ...), rail(block(...)), below(...)),
//        panel({ id, ... }))
//
// One white sheet holds the person's waiting work, grouped by time (late, then waiting, then new); each line has a
// figure in the left margin, a title, where it lives, and its age in words. Everything else lies on the desk as text.
// Every line opens something: a side sheet (panel) for "why / what is inside", a popover for a small choice, a fold
// for more rows, or a plain link to the module page for the full list.
import { html, raw, escape, toast } from './ui.js';
import { iconSvg } from './icons.js';

const svg = (name, size, cls) => raw(iconSvg(name, size).replace('class="ic"', `class="ic ${cls}"`));
export const chevron = () => svg('chevronRight', 18, 't-go');
export const warning = () => svg('alert', 16, 't-warn');
// Words only a screen reader hears: they keep the parts of a line apart when it is read as one link.
const sr = (text) => html`<span class="sr-only">${text}</span>`;
const pct = (part, whole) => (whole > 0 ? Math.max(0, Math.min(100, (part / whole) * 100)) : 0);
const width = (n) => `width:${Math.round(n * 10) / 10}%`;

// ---------- page ----------
export const dash = (...parts) => html`<div class="t-dash">${parts}</div>`;
export const wrap = (...parts) => html`<div class="t-wrap">${parts}</div>`; // pages without a sidebar (ATLAS home)

// The head: the greeting or page title, one context line (role · campus · term · as of), and the one primary action.
export const head = ({ title, context = '', actions = '' }) => html`
  <header class="t-head">
    <div><h1>${title}</h1>${context ? html`<p class="t-context">${context}</p>` : ''}</div>
    ${actions ? html`<div class="t-head-act">${actions}</div>` : ''}
  </header>`;

// The grid: the sheet (8 of 12 columns) with the rail (4) beside it; below() blocks run under the sheet.
// col() keeps the sheet and its below-the-window blocks in one left column so a tall rail leaves no hole.
export const grid = (...parts) => html`<div class="t-body"><div class="t-grid">${parts}</div></div>`;
export const col = (...parts) => html`<div class="t-col t-s8">${parts}</div>`;
export const rail = (...blocks) => html`<div class="t-rail t-s4">${blocks}</div>`;

// ---------- the sheet ----------
// amounts: the margin figures are pesos (wider margin column); wide: amounts of a million or more.
export const sheet = ({ title = 'Waiting for you', sum = '', amounts = false, wide = false, id = 'wait-h', span = 't-s8' }, ...content) => html`
  <section class="t-sheet ${span} ${amounts ? 't-amounts' : ''} ${wide ? 't-wide' : ''}" aria-labelledby="${id}">
    <div class="t-sheet-head"><h2 id="${id}">${title}</h2>${sum ? html`<span class="t-sum">${sum}</span>` : ''}</div>
    ${content}
  </section>`;

// A group of lines under a caption. late: the caption is red ("Past the office's promise", "Late or due today").
// Captions are headings (h3 under the sheet's h2), so a screen reader can move from group to group.
export const group = (caption, lines, { late = false } = {}) =>
  lines?.length ? html`<div class="t-group">${caption ? html`<h3 class="t-cap ${late ? 'late' : ''}">${caption}</h3>` : ''}${lines}</div>` : '';

// One line of waiting work.
//   fig: the margin figure (a count or an amount); title; where: the system or office it lives in; detail: one line;
//   when: the age in words ("25 days", "in 6 days"), whenNote: the reason under it ("promise: 2 working days");
//   tone: 'late' | 'soon'; href: where a click goes; opens: the id of the panel a click opens (href is then its link);
//   quiet: work not yet the person's (grey figure); one: a one-line item; action: a control that replaces the chevron.
//   said: the word a screen reader says for the tone when "Late"/"Soon" would be wrong ("Over the limit", "Needs a look");
//   '' says nothing (the words in `when` already say it).
// Read aloud, a line says its parts in order with pauses, and says "Late" or "Soon" in words (the colour is not read).
// Amber ('soon') means due within SOON_DAYS; red ('late') means past due or due today. Use dueTone(days) for dates.
export function line({ fig = '', title, where = '', detail = '', when = '', whenNote = '', tone = '', said = null, href = '', opens = '', quiet = false, one = false, action = '' }) {
  const cls = `t-line ${quiet ? 'quiet' : ''} ${one ? 'one' : ''} ${action ? 'has-act' : ''}`;
  const toneWord = said != null ? (said ? `${said}: ` : '') : tone === 'late' ? 'Late: ' : tone === 'soon' ? 'Soon: ' : '';
  const long = String(fig).replace(/<[^>]*>/g, '').length > 5;
  const inner = html`
    <span class="t-fig ${long ? 'long' : ''}">${fig}</span>
    <span class="t-what">${fig !== '' ? sr(' ') : ''}<strong>${title}</strong>${where || detail ? html`<small>${sr('. ')}${where ? html`<span class="t-where">${where}</span>${detail ? ' · ' : ''}` : ''}${detail}</small>` : ''}</span>
    <span class="t-when ${tone}">${when || whenNote ? sr(`. ${toneWord}`) : ''}${when}${whenNote ? html`<small>${when ? sr(', ') : ''}${whenNote}</small>` : ''}</span>
    ${action || chevron()}`;
  if (action) return html`<div class="${cls}">${inner}</div>`;
  const target = opens ? layerHref(opens) : href;
  return html`<a class="${cls}" href="${target}" ${opens ? html`data-opens="${opens}" aria-haspopup="dialog"` : ''}>${inner}</a>`;
}

// One rule for dates across every dashboard: due within SOON_DAYS is amber ("soon", with its word, on a date list
// too: gold marks a date, never "soon"), due today or past is red ("late"), anything later is plain.
export const SOON_DAYS = 7;
export const dueTone = (daysLeft) => (daysLeft == null || Number.isNaN(daysLeft) ? '' : daysLeft < 0 ? 'late' : daysLeft <= SOON_DAYS ? 'soon' : '');

// Nothing waiting: say so, and always name the next thing.
export const empty = (strong, next = '') => html`<p class="t-empty"><strong>${strong}</strong>${next}</p>`;
// What is clear, said once at the end of the sheet ("Every section has a teacher.").
export const clear = (text) => html`<p class="t-clear">${text}</p>`;
// A warning where money or a right is lost on a date (the one warning icon), or a plain closing note.
export const note = (text, { late = true } = {}) =>
  late ? html`<p class="t-note late">${warning()}<span>${text}</span></p>` : html`<p class="t-note plain"><span>${text}</span></p>`;
// Work that is not yet the person's, under a rule in the same sheet.
export const passedOn = (intro, lines) => (lines?.length ? html`<hr class="t-sheet-rule" /><p class="t-sub">${intro}</p>${lines}` : '');
// The line a record-changing button leaves behind ("Clocked out at 10:02 AM · Undo").
export const undoLine = (text, undo = '') => html`<p class="t-undo" role="status" tabindex="-1">${svg('check', 16, 't-check')}${text}${undo ? html` · ${undo}` : ''}</p>`;

// ---------- desk blocks ----------
export const block = ({ title, total = '', link = null, span = '', id = '' }, ...content) => html`
  <section class="t-block ${span}" ${id ? html`aria-labelledby="${id}"` : ''}>
    <div class="t-block-head"><h2 ${id ? html`id="${id}"` : ''}>${title}${total ? html` <span class="t-tot">· ${total}</span>` : ''}</h2>${link ? html`<a href="${link.href}">${link.label}</a>` : ''}</div>
    ${content}
  </section>`;
export const below = (...blocks) => blocks; // blocks under the sheet: pass span 't-s8' or 't-s12' to block()
export const val = (value, unit = '') => html`<span class="t-val">${value}${unit ? html`<small>${unit}</small>` : ''}</span>`;
export const say = (text, tone = '') => html`<p class="t-say ${tone}">${text}</p>`;
export const subcap = (text) => html`<p class="t-subcap">${text}</p>`;
// Two or three figures across: [{ value, label, unit }]
export const stats = (items, { three = items.length === 3 } = {}) => html`
  <div class="t-stats ${three ? 'three' : ''}">${items.map((s) => html`<div>${val(s.value, s.unit)}${s.label ? html`<span class="t-lab">${s.label}</span>` : ''}</div>`)}</div>`;

// A short list on the desk: [{ title, detail, n, tone, href, state }] (state: right side in words with its age under it)
export const rows = (items) => html`<ul class="t-rows">${items.map(row)}</ul>`;
export function row({ title, detail = '', n = '', nNote = '', tone = '', href = '', opens = '', cls = '' }) {
  const inner = html`<span><strong>${title}</strong>${detail ? html`<small>${sr('. ')}${detail}</small>` : ''}</span>${n !== '' ? html`<span class="t-n ${tone} ${nNote ? 't-state' : ''}">${sr(': ')}${n}${nNote ? html`<small>${sr(', ')}${nNote}</small>` : ''}</span>` : ''}`;
  const target = opens ? layerHref(opens) : href;
  return html`<li>${target ? html`<a class="t-row ${cls}" href="${target}" ${opens ? html`data-opens="${opens}" aria-haspopup="dialog"` : ''}>${inner}</a>` : html`<div class="t-row ${cls}">${inner}</div>`}</li>`;
}

// Dates in gold numerals: [{ date: 'YYYY-MM-DD', title, detail }], or times and other numerals [{ day, sub, title, detail }].
// One rule for every dashboard: when the block's head names the month (block({ total: monthOf(items) }) and
// dates(items, { monthInHead: true })), each numeral carries its weekday; a list that spans months, or one whose head
// does not name the month, shows the month under each numeral.
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// The month a list of dates falls in ("December"), for its block's head; '' when the list spans months.
export function monthOf(items = []) {
  const months = new Set(items.filter((d) => d?.date).map((d) => String(d.date).slice(0, 7)));
  return months.size === 1 ? MONTHS[Number([...months][0].slice(5, 7)) - 1] : '';
}
export const dates = (items, { monthInHead = false } = {}) => {
  const weekday = monthInHead && monthOf(items) !== '';
  return html`${items.map((d) => {
    const [y, m, day] = d.date ? String(d.date).slice(0, 10).split('-').map(Number) : [];
    const under = d.date ? (weekday ? DOW[new Date(Date.UTC(y, m - 1, day)).getUTCDay()] : MON[m - 1]) : d.sub ?? '';
    return html`<div class="t-date ${d.time ? 't-time' : ''} ${d.done ? 'done' : ''}"><span class="t-day">${d.date ? day : d.day}<small>${sr(' ')}${under}</small></span><span>${sr(': ')}<strong>${d.title}</strong>${d.detail ? html`<small>${d.detail}</small>` : ''}</span></div>`;
  })}`;
};

// ---------- charts (one hue, the value always written) ----------
// A meter: part of a limit. label is what a screen reader says ("13 of 50 receipts left").
export const meter = (part, whole, label) => html`<div class="t-meter" role="img" aria-label="${label}"><i style="${width(pct(part, whole))}"></i></div>`;
// A split meter: used so far plus what this document adds.
export const splitMeter = (used, adds, whole, label) => html`<div class="t-meter t-split" role="img" aria-label="${label}"><i style="${width(pct(used, whole))}"></i><i class="s2" style="${width(pct(adds, whole))}"></i></div>`;
// A weight bar: up to three parts of a whole (show the largest two plus "other" when there are more).
export const weight = (parts, label) => {
  const total = parts.reduce((s, p) => s + (Number(p.value) || 0), 0);
  return html`<div class="t-weight" role="img" aria-label="${label}">${parts.slice(0, 3).map((p, i) => html`<i class="${i ? `s${i + 1}` : ''}" style="${width(pct(p.value, total))}"></i>`)}</div>`;
};
export const key = (i = 0) => html`<span class="t-key ${i ? `s${i + 1}` : ''}" aria-hidden="true"></span>`;
// A bar list: [{ label, detail, value, shown, href, opens, none }]; widths are relative to the largest value (or max).
export function bars(items, { max } = {}) {
  const top = max ?? Math.max(0, ...items.filter((b) => b.value != null).map((b) => Number(b.value) || 0));
  return html`<div class="t-bars">${items.map((b) => {
    if (b.caption) return html`<p class="t-subcap">${b.caption}</p>`;
    const target = b.opens ? layerHref(b.opens) : b.href;
    const label = target ? html`<a class="t-link" href="${target}" ${b.opens ? html`data-opens="${b.opens}" aria-haspopup="dialog"` : ''}>${b.label}</a>` : b.label;
    return html`<div class="t-bar-row"><span>${label}${b.detail ? html` <small>${b.detail}</small>` : ''}</span><span class="t-bar" aria-hidden="true"><i style="${width(pct(b.value, top))}"></i></span><span class="t-n ${b.none ? 'none' : ''} ${b.tone || ''}">${sr(': ')}${b.shown ?? b.value}</span></div>`;
  })}</div>`;
}
// A row that opens in place, for detail the person rarely needs.
export const fold = ({ label, detail = '', n = '', id = '' }, body) => html`
  <details class="t-fold" ${id ? html`data-fold="${id}"` : ''}><summary>${svg('chevronRight', 16, 't-chev')}<span><strong>${label}</strong>${detail ? html`<small>${detail}</small>` : ''}</span><span class="t-n">${n}</span></summary><div class="t-fold-body">${body}</div></details>`;

// ---------- controls ----------
export const btn = (label, { href = '', second = false, attrs = '' } = {}) =>
  href ? html`<a class="t-btn ${second ? 'second' : ''}" href="${href}" ${raw(attrs)}>${label}</a>` : html`<button type="button" class="t-btn ${second ? 'second' : ''}" ${raw(attrs)}>${label}</button>`;
export const kv = (pairs) => html`<dl class="t-kv">${pairs.filter(Boolean).map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl>`;

// A popover for a small choice on one control (campus, term, period, fund). items: [{ label, detail, href, checked, attrs }]
export const popover = ({ id, label, title = '', items, end = false, button = '' }) => html`
  <div class="t-pop-wrap">
    ${button || html`<button type="button" class="t-btn second" data-toggle="${id}" aria-haspopup="menu" aria-expanded="false" aria-controls="pop-${id}">${label}</button>`}
    <div class="t-pop ${end ? 'end' : ''}" id="pop-${id}" data-pop="${id}" hidden>
      ${title ? html`<p class="t-pop-title" id="pop-${id}-t">${title}</p>` : ''}
      <div role="menu" ${title ? html`aria-labelledby="pop-${id}-t"` : html`aria-label="${label}"`}>
      ${items.map((it) => {
        const inner = html`<span>${it.label}${it.detail ? html`<small>${it.detail}</small>` : ''}</span>${it.checked ? svg('check', 16, 't-check') : ''}`;
        const role = it.checked != null ? html`role="menuitemradio" aria-checked="${it.checked ? 'true' : 'false'}"` : html`role="menuitem"`;
        return it.href ? html`<a href="${it.href}" ${role} ${raw(it.attrs || '')}>${inner}</a>` : html`<button type="button" ${role} ${raw(it.attrs || '')}>${inner}</button>`;
      })}
      </div>
    </div>
  </div>`;

// ---------- side sheets ----------
// The link that opens a panel: the dashboard's own route with ?open=<id>, so a layer can be linked and reloaded.
export function layerHref(id) {
  const [path, q = ''] = location.hash.replace(/^#/, '').split('?');
  const params = new URLSearchParams(q);
  params.set('open', id);
  return `#${path || '/'}?${params}`;
}

// A side sheet: the line's figure again, its title, why (in one sentence, red when late), one line of context,
// the body, and the one next action in the footer. body may be '' when the dashboard loads it on open (wireLayers' load).
// The reason under the title takes the tone of the line that opened it (wireLayers), so a red line opens a red reason.
export const panel = ({ id, fig = '', title, why = '', whyLate = false, context = '', body = '', foot = '' }) => html`
  <aside class="t-panel" data-layer="${id}" role="dialog" aria-modal="true" aria-labelledby="layer-${id}-h" ${why ? html`aria-describedby="layer-${id}-why"` : ''} tabindex="-1" hidden>
    <div class="t-panel-head">
      <span class="t-panel-fig">${fig}</span>
      <button type="button" class="t-close" data-close aria-label="Close">${svg('chevronLeft', 18, 't-back-ic t-back')}<span class="t-back">Back</span>${svg('x', 18, 't-x')}</button>
      <h2 id="layer-${id}-h">${title}</h2>
      ${why ? html`<p id="layer-${id}-why" class="${whyLate ? 'late' : ''}">${why}</p>` : ''}${context ? html`<p>${context}</p>` : ''}
    </div>
    <div class="t-panel-body">${body}</div>
    ${foot ? html`<div class="t-panel-foot">${foot}</div>` : ''}
  </aside>`;
export const scrim = () => html`<div class="t-scrim" data-scrim hidden></div>`;

// Wires the side sheets and popovers inside root. Call after mount(); return its result as (part of) the view's
// cleanup. query.open opens a panel on arrival. load: { [id]: async (bodyEl, panelEl) => {} } fills a panel the
// first time it opens. onClose(id) runs after a panel closes.
export function wireLayers(root, { query = {}, load = {}, onClose = null } = {}) {
  let opener = null;
  let pendingClose = null; // closed with Back's step: onClose waits until the address has caught up
  const loaded = new Set();
  if (!root.querySelector('[data-scrim]') && root.querySelector('.t-panel')) root.querySelector('.t-dash')?.insertAdjacentHTML('beforeend', String(scrim()));
  const scrimEl = root.querySelector('[data-scrim]');
  const panels = () => [...root.querySelectorAll('.t-panel')];
  const openInUrl = () => new URLSearchParams(location.hash.split('?')[1] || '').get('open');
  // Opening a side sheet adds a step to the browser's history, so the phone's (or browser's) Back closes it.
  const setUrl = (id, { push = false } = {}) => {
    const [path, q = ''] = location.hash.replace(/^#/, '').split('?');
    const params = new URLSearchParams(q);
    if (id) params.set('open', id);
    else params.delete('open');
    const s = params.toString();
    const url = `${location.pathname}${location.search}#${path}${s ? `?${s}` : ''}`;
    if (push) history.pushState({ ...(history.state || {}), tLayer: id }, '', url);
    else history.replaceState({ ...(history.state || {}), tLayer: null }, '', url);
  };
  function open(id, from = null, { push = true } = {}) {
    const p = root.querySelector(`.t-panel[data-layer="${CSS.escape(id)}"]`);
    if (!p) return false;
    closePops();
    panels().forEach((x) => (x.hidden = x !== p));
    if (scrimEl) scrimEl.hidden = false;
    opener = from || root.querySelector(`[data-opens="${CSS.escape(id)}"]`);
    root.querySelectorAll('[data-opens]').forEach((el) => el.classList.toggle('is-open', el === opener)); // only the line that opened it
    // the reason under the title says it in the line's colour
    const whyEl = p.querySelector(`#layer-${CSS.escape(id)}-why`);
    const tone = opener?.querySelector('.t-when.late, .t-n.late') ? 'late' : opener?.querySelector('.t-when.soon, .t-n.soon') ? 'soon' : null;
    if (whyEl && opener) { whyEl.classList.toggle('late', tone === 'late'); whyEl.classList.toggle('soon', tone === 'soon'); }
    if (openInUrl() !== id) setUrl(id, { push });
    document.body.classList.add('t-layer-open');
    p.focus({ preventScroll: true });
    if (load[id] && !loaded.has(id)) {
      loaded.add(id);
      const bodyEl = p.querySelector('.t-panel-body');
      Promise.resolve(load[id](bodyEl, p)).catch((err) => {
        loaded.delete(id);
        bodyEl.innerHTML = `<p class="t-say late">${escape(err?.message || 'This could not be loaded.')}</p>`;
      });
    }
    return true;
  }
  function close({ fromHistory = false } = {}) {
    const shown = panels().find((x) => !x.hidden);
    if (!shown) return;
    shown.hidden = true;
    if (scrimEl) scrimEl.hidden = true;
    root.querySelectorAll('[data-opens].is-open').forEach((el) => el.classList.remove('is-open'));
    document.body.classList.remove('t-layer-open');
    if (!fromHistory) {
      if (history.state?.tLayer) {
        pendingClose = shown.dataset.layer;
        history.back(); // the step the panel added; onClose runs once the address is back (onPop)
      } else if (openInUrl()) setUrl('');
    }
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    opener = null;
    if (!pendingClose) onClose?.(shown.dataset.layer);
  }
  function closePops(except = null) {
    root.querySelectorAll('.t-pop[data-pop]').forEach((pop) => {
      if (pop === except) return;
      pop.hidden = true;
      root.querySelector(`[data-toggle="${CSS.escape(pop.dataset.pop)}"]`)?.setAttribute('aria-expanded', 'false');
    });
  }
  function onClick(e) {
    const opensEl = e.target.closest('[data-opens]');
    if (opensEl && root.contains(opensEl)) {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return; // a new tab gets the link
      if (open(opensEl.dataset.opens, opensEl)) e.preventDefault();
      return;
    }
    if (e.target.closest('[data-close]') || e.target.closest('[data-scrim]')) {
      e.preventDefault();
      close();
      return;
    }
    const toggle = e.target.closest('[data-toggle]');
    if (toggle && root.contains(toggle)) {
      e.preventDefault();
      const pop = root.querySelector(`.t-pop[data-pop="${CSS.escape(toggle.dataset.toggle)}"]`);
      if (!pop) return;
      const show = pop.hidden;
      closePops(pop);
      pop.hidden = !show;
      toggle.setAttribute('aria-expanded', String(show));
      if (show) pop.querySelector('a, button')?.focus();
      return;
    }
    if (!e.target.closest('.t-pop')) closePops();
  }
  function onKey(e) {
    if (document.querySelector('.modal-backdrop')) return; // a question asked over the side sheet answers its own keys
    const openPop = root.querySelector('.t-pop[data-pop]:not([hidden])');
    if (openPop && openPop.contains(document.activeElement) && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
      const items = [...openPop.querySelectorAll('[role^="menuitem"]:not([aria-disabled="true"])')];
      const i = items.indexOf(document.activeElement);
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      e.preventDefault();
      items[next]?.focus();
      return;
    }
    if (openPop && e.key === 'Tab' && openPop.contains(document.activeElement)) {
      closePops(); // Tab leaves the menu, as in any menu
      return;
    }
    if (e.key === 'Escape') {
      const pop = root.querySelector('.t-pop[data-pop]:not([hidden])');
      if (pop) {
        closePops();
        root.querySelector(`[data-toggle="${CSS.escape(pop.dataset.pop)}"]`)?.focus();
        return;
      }
      if (panels().some((x) => !x.hidden)) {
        e.preventDefault();
        close();
      }
      return;
    }
    if (e.key === 'Tab') {
      // keep the focus inside an open side sheet
      const p = panels().find((x) => !x.hidden);
      if (!p) return;
      const f = [...p.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent);
      if (!f.length) return;
      if (e.shiftKey && (document.activeElement === f[0] || document.activeElement === p)) {
        e.preventDefault();
        f.at(-1).focus();
      } else if (!e.shiftKey && document.activeElement === f.at(-1)) {
        e.preventDefault();
        f[0].focus();
      }
    }
  }
  // Back and Forward: the address says which side sheet (if any) is open.
  function onPop() {
    if (!root.isConnected) return;
    // Back while a question is asked over a side sheet answers the question (Cancel), as Esc does; the side
    // sheet stays open and gets its history step back, so nothing is done behind the person's back.
    const shownPanel = panels().find((x) => !x.hidden);
    const question = document.querySelector('.modal-backdrop');
    if (question && shownPanel && !pendingClose) {
      question.querySelector('[data-close]')?.click();
      if (document.body.contains(question)) question.remove();
      if (openInUrl() !== shownPanel.dataset.layer) setUrl(shownPanel.dataset.layer, { push: true });
      return;
    }
    if (pendingClose) {
      const done = pendingClose;
      pendingClose = null;
      onClose?.(done);
      return;
    }
    const id = openInUrl();
    if (id) open(id, null, { push: false });
    else close({ fromHistory: true });
  }
  root.addEventListener('click', onClick);
  document.addEventListener('keydown', onKey);
  window.addEventListener('popstate', onPop);
  // A link to a side sheet that is no longer here (its work was done, or the list changed since) is said, not
  // silent; a page that could not be read already says so (role=alert), so it says nothing more.
  if (query.open) {
    if (!open(query.open, null, { push: false })) {
      setUrl(null);
      if (!root.querySelector('.t-empty[role="alert"], .t-empty[role="status"]')) toast('That is no longer waiting for you. The list shows what waits now.');
    }
  } else if (focusAfterRedraw) focusResult(root);
  focusAfterRedraw = false;
  return Object.assign(
    () => {
      root.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('popstate', onPop);
      document.body.classList.remove('t-layer-open');
    },
    { open, close }
  );
}

// Draws the dashboard again from the server (after an action made in a side sheet), through the router so the
// sidebar's counts follow. Call it once the side sheet is closed (wireLayers' onClose), or the panel reopens.
let focusAfterRedraw = false;
export const redraw = () => {
  focusAfterRedraw = true; // the page drawn again puts the focus on its result (focusResult)
  window.dispatchEvent(new Event('dash:redraw'));
};
// After an action: the focus goes to its result line (undoLine), or else to the sheet's title, so a keyboard or
// screen-reader user is not left on a button that has gone.
export function focusResult(root) {
  const target = root.querySelector('.t-undo') || root.querySelector('.t-sheet-head h2');
  if (!target) return;
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: false });
}

// The sheet while the page reads, and when it could not be read: the head stays, so the page never looks broken.
// sheetTitle: the sheet's own title when it is not "Waiting for you" ("To do", "Worth a look").
export const loadingSheet = (title, { context = '', sheetTitle = 'Waiting for you' } = {}) =>
  dash(head({ title, context }), grid(sheet({ title: sheetTitle }, html`<p class="t-empty" role="status"><strong>Reading what waits for you…</strong></p>`)));
export const failedSheet = (title, message = '', { context = '', sheetTitle = 'Waiting for you' } = {}) =>
  dash(head({ title, context }), grid(sheet({ title: sheetTitle }, html`<p class="t-empty" role="alert"><strong>What waits for you could not be read just now.</strong> ${message ? `${String(message).replace(/[.\s]*$/, '')}. ` : ''}Reload the page to try again.</p>`)));

// ---------- words ----------
// An age or a due date in words: ageWords(25) → '25 days'; dueWords(6) → 'in 6 days'; dueWords(0) → 'today'.
export const plural = (n, one, many = `${one}s`) => `${Number(n).toLocaleString('en-PH')} ${n === 1 ? one : many}`;
// ---------- the school's clock ----------
// Every dashboard reads the day and the hour in Philippine time (Asia/Manila), whatever the computer's own zone:
// the server's "today" is Manila's, so a laptop set to another zone must not move a wait by a day.
// (The same reading as shared/home-today.js manilaClock, kept here so this file loads on its own in the tests.)
const manila = (now) => new Date(now.getTime() + 8 * 3600000); // UTC+8, no daylight saving: read with getUTC*
export const manilaYmd = (iso) => (iso && !Number.isNaN(Date.parse(iso)) ? manila(new Date(iso)).toISOString().slice(0, 10) : '');
export const greetingAt = (now = new Date()) => {
  const h = manila(now).getUTCHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
};
// "as of 8:40 AM, Thursday 17 December"
export const asOfWords = (now = new Date()) => {
  const m = manila(now);
  const h = m.getUTCHours();
  const day = m.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).replace(',', '');
  return `as of ${h % 12 || 12}:${String(m.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}, ${day}`;
};

export const ageWords = (days) => (days <= 0 ? 'today' : days === 1 ? '1 day' : plural(days, 'day'));
export const dueWords = (days) => (days < 0 ? `${plural(-days, 'day')} late` : days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${plural(days, 'day')}`);
export const daysBetween = (fromYmd, toYmd) => Math.round((Date.parse(`${toYmd}T00:00:00Z`) - Date.parse(`${fromYmd}T00:00:00Z`)) / 86400000);

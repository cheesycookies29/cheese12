// Small UI helpers: escaped HTML templates, formatting, modal and toast.

class Raw {
  constructor(s) {
    this.s = s;
  }
  toString() {
    return this.s;
  }
}
export const raw = (s) => new Raw(s);

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escape = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);

function render(v) {
  if (v == null || v === false) return '';
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(render).join('');
  return escape(v);
}

// Tagged template: interpolated values are escaped unless wrapped in raw()/html``.
export function html(strings, ...values) {
  let out = strings[0];
  values.forEach((v, i) => (out += render(v) + strings[i + 1]));
  return new Raw(out);
}

export function mount(el, content) {
  el.innerHTML = render(content);
  labelTables(el);
  watchScrollers(el);
}

// Areas that scroll sideways (wide tables, tabs, the timetable) get data-more = left, right
// or both, so the CSS can fade the edge where there is more to see. Tabs also scroll their
// active tab into view.
function updateScroller(s) {
  const max = s.scrollWidth - s.clientWidth;
  const left = s.scrollLeft > 2;
  const right = s.scrollLeft < max - 2;
  const more = max > 2 ? (left && right ? 'both' : left ? 'left' : right ? 'right' : '') : '';
  if (s.dataset.more !== more) s.dataset.more = more;
}
export function watchScrollers(root) {
  const list = [...root.querySelectorAll('.scroll-x, .tabs')];
  const own = root.closest?.('.scroll-x, .tabs');
  if (own) list.push(own);
  for (const s of list) {
    if (!s.dataset.watched) {
      s.dataset.watched = '1';
      s.addEventListener('scroll', () => updateScroller(s), { passive: true });
      const active = s.matches('.tabs') && s.querySelector('.active');
      if (active && active.offsetLeft + active.offsetWidth > s.clientWidth) s.scrollLeft = active.offsetLeft - 16;
    }
    updateScroller(s);
  }
}
if (typeof window !== 'undefined') {
  window.addEventListener('resize', () => document.querySelectorAll('[data-watched]').forEach(updateScroller));
  window.addEventListener('load', () => document.querySelectorAll('[data-watched]').forEach(updateScroller));
}

// Copy each column heading onto its cells (data-label), so on phones a table row
// can be shown as a card of "Label: value" lines. Grids that need columns opt out
// with .no-stack (and a few known grid tables below).
const KEEP_AS_GRID = '.no-stack, .matrix, .att-table, .gradebook';
export function labelTables(root) {
  const tables = root.matches?.('table.table') ? [root] : root.querySelectorAll('table.table');
  for (const table of tables) {
    if (table.matches(KEEP_AS_GRID)) continue;
    table.classList.add('stackable');
    // A heading can give a fuller label for phones with data-label (e.g. a leave type's name for "VL").
    // A table inside a cell has headings of its own: each table labels only its own rows.
    const own = (sel) => [...table.querySelectorAll(sel)].filter((x) => x.closest('table') === table);
    const heads = own('thead th').map((th) => th.dataset.label || th.textContent.trim());
    for (const row of own('tbody tr, tfoot tr')) {
      let col = 0;
      for (const cell of row.children) {
        const label = heads[col] || '';
        col += Number(cell.getAttribute('colspan')) || 1;
        if (cell.querySelector('table')) { cell.classList.add('cell-wide'); continue; }
        if (!label || cell.hasAttribute('data-label')) continue;
        cell.setAttribute('data-label', label);
        // Keep the value together (e.g. an amount and its "/month") on the right of its label.
        if (cell.childNodes.length > 1) cell.innerHTML = `<span class="cell-v">${cell.innerHTML}</span>`;
        if (/\S{25,}/.test(cell.textContent)) cell.classList.add('cell-long'); // an e-mail address: may break on a phone
        // Blank cells ("—") are hidden on phones to keep each card short.
        if (/^[—–-]?$/.test(cell.textContent.trim()) && !cell.querySelector('button, input, select, a')) cell.classList.add('is-empty');
      }
    }
  }
}


// Pesos and plain amounts (payroll), minutes as "1h 05m", "HH:MM" as "8:05 AM".
const peso = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
const num = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = (n) => peso.format(Number(n) || 0);
export const amount = (n) => num.format(Number(n) || 0);
export function fmtMinutes(mins) {
  if (!mins) return '—';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
}
export function fmtTime(hhmm) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
export const fullName = (e) => `${e.firstName} ${e.lastName}`;
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function fmtDate(ymd, opts = { month: 'short', day: 'numeric', year: 'numeric' }) {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  // Non-breaking spaces: a date never wraps in the middle ("Sep 1," / "2020") in a narrow table cell.
  return new Date(y, m - 1, d).toLocaleDateString('en-PH', opts).replace(/ /g, '\u00a0');
}

// 'YYYY-MM-DDTHH:MM' (local) or an ISO timestamp → "Aug 20, 2026, 11:59 PM"
export function fmtDateTime(value) {
  if (!value) return '';
  const d = value.length === 16 ? new Date(`${value}:00`) : new Date(value);
  return d.toLocaleString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function timeAgo(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  const h = Math.floor(s / 3600);
  if (s < 86400) return `${h} ${h === 1 ? 'hour' : 'hours'} ago`;
  const d = Math.floor(s / 86400);
  if (s < 86400 * 7) return `${d} ${d === 1 ? 'day' : 'days'} ago`;
  return fmtDate(iso.slice(0, 10));
}

// Local 'YYYY-MM-DDTHH:MM' now, to compare with due dates.
export const nowLocal = (d = new Date()) => `${today(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

const pad = (n) => String(n).padStart(2, '0');
export const today = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const addDays = (ymd, n) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return today(new Date(y, m - 1, d + n));
};

export const initials = (name) => String(name ?? '').trim().split(/\s+/).map((w) => [...w][0] || '').slice(0, 2).join('').toUpperCase();

let toastTimer;
// The message area is a live region from the start, so screen readers announce every message.
const toastEl = typeof document !== 'undefined' && document.getElementById('toast');
if (toastEl) {
  toastEl.setAttribute('role', 'status');
  toastEl.setAttribute('aria-live', 'polite');
}
// Safari on a phone shows :active (what is pressed answers, css/styles.css) only on a page that listens for touches.
if (typeof document !== 'undefined') document.addEventListener?.('touchstart', () => {}, { passive: true });
// Messages are announced to screen readers; errors stay longer (they are usually longer, and need reading).
export function toast(message, type = 'ok') {
  const el = document.getElementById('toast');
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.setAttribute('aria-live', type === 'error' ? 'assertive' : 'polite');
  el.textContent = message;
  el.className = `show ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = ''), type === 'error' ? Math.max(6000, message.length * 70) : 3500);
}

// "Skip to content" (the first link of every page): the focus goes to the page's heading, past the top
// bar and the sidebar. Handled here because the address after # is the app's page, not an anchor.
export function focusContent() {
  const main = (document.body.classList.contains('auth-mode') && document.querySelector('#auth main')) || document.getElementById('app');
  if (!main) return;
  const target = main.querySelector('h1') || main;
  target.setAttribute('tabindex', '-1');
  target.focus();
  target.scrollIntoView?.({ block: 'start' });
}
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    if (!e.target.closest?.('.skip-link')) return;
    e.preventDefault();
    focusContent();
  });
}

// ----- Unsaved work -----
// Forms on the page can hold unsaved work. The app frame (shell.js) asks unsaved.any() before it leaves
// the page (another page, reload, closing the tab) and asks the person first. check: a view's own test
// (ctx.dirty = () => …); trackers: the forms watched with trackChanges. Both are cleared on a new page.
export const unsaved = {
  check: null,
  trackers: [],
  any() {
    return Boolean(this.check?.()) || this.trackers.some((t) => t());
  },
  clear() {
    this.check = null;
    this.trackers = [];
  },
};
// Typing or picking in `root` (a form, or any element that holds the fields) marks the page as changed.
// Call saved() once stored; touch() marks a change made without typing (a row removed, a file picked).
// Search boxes, toolbars of filters and anything inside [data-no-track] do not count.
// onChange(changed): told when the form becomes changed or saved (to show a "not saved yet" note).
export function trackChanges(root, { onChange = null } = {}) {
  let changed = false;
  const set = (on) => {
    if (changed === on) return;
    changed = on;
    onChange?.(on);
  };
  const mark = (e) => {
    if (e.target.closest?.('[data-no-track], .toolbar, [type=search]')) return;
    set(true);
  };
  root.addEventListener('input', mark);
  root.addEventListener('change', mark);
  unsaved.trackers = unsaved.trackers.filter((t) => t.root !== root && document.body.contains(t.root)); // forms redrawn since
  const isChanged = () => changed && document.body.contains(root);
  isChanged.root = root;
  unsaved.trackers.push(isChanged);
  return {
    saved: () => set(false),
    touch: () => set(true),
    get changed() {
      return changed;
    },
  };
}

// Every page form in `root` (the cards with a Save button; not toolbars of filters) is watched. For views
// that draw themselves again after a save, nothing more is needed: a redrawn form starts unchanged.
// Returns saved(form) for a view that keeps the form on screen after saving.
export function trackForms(root, selector = 'form.card') {
  const map = new Map([...root.querySelectorAll(selector)].map((f) => [f, trackChanges(f)]));
  return { saved: (form) => map.get(form)?.saved(), touch: (form) => map.get(form)?.touch() };
}

// A card that redraws itself after its own Save (its box stays, its content is replaced): changes in it
// count as unsaved until that redraw.
export function trackRedrawn(box) {
  const t = trackChanges(box);
  new MutationObserver(() => t.saved()).observe(box, { childList: true });
  return t;
}

// "On this page": a row of buttons, one per card heading in `root`, that scroll to the card (a long
// settings page). The address does not change, so nothing typed is lost. Returns the element to place.
export function pageIndex(root, { label = 'On this page' } = {}) {
  // A heading's words, without a badge beside them ("To confirm").
  const words = (h) => {
    const c = h.cloneNode(true);
    c.querySelectorAll('.badge, svg').forEach((x) => x.remove());
    return c.textContent.trim();
  };
  const heads = [...root.querySelectorAll('.card > h2, .card > .card-head > h2, .card > header > h2')].filter(words);
  const nav = document.createElement('nav');
  nav.className = 'page-index';
  nav.setAttribute('aria-label', label);
  nav.innerHTML = `<span class="page-index-label">${escape(label)}</span>` + heads.map((h) => `<button type="button" class="btn sm" data-goto="${escape(words(h))}">${escape(words(h))}</button>`).join('');
  nav.addEventListener('click', (e) => {
    const b = e.target.closest('[data-goto]');
    if (!b) return;
    // Found again by its words: a card may have been redrawn since the index was made.
    const h = [...root.querySelectorAll('.card h2')].find((x) => words(x) === b.dataset.goto);
    if (!h) return;
    h.setAttribute('tabindex', '-1');
    h.closest('.card').scrollIntoView({ block: 'start' });
    h.focus({ preventScroll: true });
  });
  nav.hidden = heads.length < 3;
  return nav;
}

// A form's message: shown, announced (role="alert") and, when the browser knows which fields are
// wrong (required, pattern, type), those are marked and the first one takes the focus.
// mark: fields the server refused (a wrong username or password), marked and focused the same way.
export function showFormError(form, errorEl, message, { mark = [] } = {}) {
  if (!errorEl) return;
  errorEl.setAttribute('role', 'alert');
  errorEl.hidden = false;
  errorEl.textContent = message;
  const fields = [...form.querySelectorAll('input:not([type=hidden]), select, textarea')].filter((f) => !f.disabled && f.offsetParent !== null);
  let wrong = fields.filter((f) => !f.validity.valid);
  if (!wrong.length) wrong = mark.filter((f) => fields.includes(f));
  for (const f of fields) {
    if (wrong.includes(f)) f.setAttribute('aria-invalid', 'true');
    else f.removeAttribute('aria-invalid');
  }
  if (!form.dataset.invalidWatch) {
    form.dataset.invalidWatch = '1';
    form.addEventListener('input', (e) => e.target.removeAttribute?.('aria-invalid'));
  }
  if (wrong[0]) wrong[0].focus();
  else {
    errorEl.scrollIntoView?.({ block: 'nearest' });
    // The focus is not left on nothing (a disabled button drops it): back to the form's button.
    if (!form.contains(document.activeElement)) form.querySelector('[type=submit]:not([disabled])')?.focus();
  }
}

// Opens a modal containing a form. `onSubmit(formData)` may throw to keep it open.
// subtitle: a line under the title; submitLabel null = a read-only window with only a close button.
// Closing a form that has been typed in (Escape, ×, Cancel) asks first; guard: false
// switches the question off (a search or filter window, where nothing is lost).
let modalSeq = 0;
// describe: the dialog's body is its question (confirmDialog), so a screen reader says it on opening.
export function modal({ title, subtitle = '', body, submitLabel = 'Save', cancelLabel = 'Cancel', onSubmit, wide = false, className = '', guard = true, describe = false }) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const mid = `modal-${++modalSeq}`;
  backdrop.innerHTML = render(html`
    <form class="modal ${wide ? 'wide' : ''} ${className}" novalidate role="dialog" aria-modal="true" aria-labelledby="${mid}-t" ${describe || subtitle ? html`aria-describedby="${describe ? `${mid}-b` : `${mid}-s`}"` : ''}>
      <header><div class="modal-title"><h2 id="${mid}-t">${title}</h2>${subtitle ? html`<p id="${mid}-s">${subtitle}</p>` : ''}</div><button type="button" class="icon-btn" data-close aria-label="Close">×</button></header>
      <div class="modal-body" id="${mid}-b">${body}</div>
      <p role="alert" class="form-error" hidden></p>
      <footer>
        <button type="button" class="btn" data-close>${submitLabel === null && cancelLabel === 'Cancel' ? 'Close' : cancelLabel}</button>
        ${submitLabel === null ? '' : html`<button type="submit" class="btn primary">${submitLabel}</button>`}
      </footer>
    </form>`);
  const opener = document.activeElement; // focus goes back here when the dialog closes
  document.body.appendChild(backdrop);
  labelTables(backdrop);
  watchScrollers(backdrop);
  const form = backdrop.querySelector('form');
  const errorEl = backdrop.querySelector('.form-error');
  // Typed input (not a tick box or a pick that the person can redo in one click) is work to lose.
  // form.dataset.typed tells the app frame too, which asks before another page replaces the dialog.
  let typed = false;
  const setTyped = (on) => {
    typed = on;
    if (on) form.dataset.typed = '1';
    else delete form.dataset.typed;
  };
  if (guard && submitLabel !== null) {
    form.addEventListener('input', (e) => {
      if (e.isTrusted && e.target.matches?.('input:not([type=checkbox]):not([type=radio]):not([type=search]), textarea, [contenteditable]') && !e.target.closest('[data-no-track]')) setTyped(true);
    });
  }
  // Keyboard: Escape closes; Tab and Shift+Tab stay inside the dialog (the topmost one).
  const focusables = () => [...form.querySelectorAll('button, [href], input:not([type=hidden]), select, textarea, [tabindex]:not([tabindex="-1"])')].filter((x) => !x.disabled && x.offsetParent !== null);
  const onKey = (e) => {
    if (!document.body.contains(backdrop)) return document.removeEventListener('keydown', onKey); // removed by a page change
    if (backdrop !== [...document.querySelectorAll('.modal-backdrop')].at(-1)) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      dismiss();
    } else if (e.key === 'Tab') {
      const f = focusables();
      if (!f.length) return;
      const inside = form.contains(document.activeElement);
      if (e.shiftKey && (!inside || document.activeElement === f[0])) {
        e.preventDefault();
        f.at(-1).focus();
      } else if (!e.shiftKey && (!inside || document.activeElement === f.at(-1))) {
        e.preventDefault();
        f[0].focus();
      }
    }
  };
  document.addEventListener('keydown', onKey);
  const close = () => {
    backdrop.remove();
    document.removeEventListener('keydown', onKey);
    if (opener && document.body.contains(opener)) opener.focus();
  };
  // The person closes the dialog (Escape, ×, Cancel): typed input is not thrown away unasked.
  let asking = false;
  const dismiss = async () => {
    if (!typed) return close();
    if (asking) return;
    asking = true;
    const discard = await confirmDialog('What you typed here has not been saved.', { title: 'Discard your changes?', confirmLabel: 'Discard', cancelLabel: 'Keep editing', danger: false });
    asking = false;
    if (discard) close();
  };
  backdrop.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', dismiss));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]');
    if (!btn) return;
    btn.disabled = true;
    const wasTyped = typed;
    setTyped(false); // being saved: a page change made by onSubmit is not "leaving without saving"
    try {
      await onSubmit(form);
      close();
    } catch (err) {
      setTyped(wasTyped);
      btn.disabled = false; // before the error: with no field to mark, the focus goes back to the button
      showFormError(form, errorEl, err.message);
    } finally {
      btn.disabled = false;
    }
  });
  // The focus goes into the dialog: its first field, or (a question with no field) its Cancel button.
  (form.querySelector('.modal-body input:not([type=hidden]), .modal-body select, .modal-body textarea') || form.querySelector('footer .btn'))?.focus();
  return { form, close };
}

export function confirmDialog(message, { confirmLabel = 'Delete', cancelLabel = 'Cancel', danger = true, title = 'Please confirm' } = {}) {
  return new Promise((resolve) => {
    let confirmed = false;
    const { form } = modal({
      title,
      body: html`<p>${message}</p>`,
      describe: true,
      submitLabel: confirmLabel,
      cancelLabel,
      onSubmit: () => {
        confirmed = true;
        resolve(true);
      },
    });
    if (danger) form.querySelector('[type=submit]').classList.add('danger');
    const observer = new MutationObserver(() => {
      if (!document.body.contains(form)) {
        observer.disconnect();
        if (!confirmed) resolve(false);
      }
    });
    observer.observe(document.body, { childList: true });
  });
}

export function downloadFile(filename, content, type = 'text/csv') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// A cell that starts like a formula (= + - @, or a tab or carriage return) gets a leading
// apostrophe, so Excel and Google Sheets show it as text instead of running it.
export function toCsv(rows) {
  const cell = (c) => {
    const s = String(c ?? '');
    return /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  };
  return rows.map((r) => r.map((c) => `"${cell(c).replace(/"/g, '""')}"`).join(',')).join('\n');
}

export const badge = (text, kind = '') => html`<span class="badge ${kind}">${text}</span>`;

// Enrollment status → badge colour.
const STATUS_KIND = { enrolled: 'green', completed: 'blue', pending: 'amber', waitlisted: 'amber', dropped: 'gray', rejected: 'red', active: 'green', disabled: 'gray', open: 'green', closed: 'gray', cancelled: 'red', archived: 'gray' };
export const statusBadge = (status, label = status) => badge(label.charAt(0).toUpperCase() + label.slice(1), STATUS_KIND[status] || '');

// Form helpers
export const formData = (form) => Object.fromEntries(new FormData(form));
export const option = (value, label, selected) => html`<option value="${value}" ${selected ? 'selected' : ''}>${label}</option>`;
export const empty = (title, text = '') => html`<div class="card empty"><h2>${title}</h2>${text ? html`<p>${text}</p>` : ''}</div>`;

// "48.5 KB" instead of 49672.
export function fmtSize(bytes) {
  if (bytes == null) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// Reads a picked file for upload: { name, type, data (base64) }.
// The browser stops files over 15 MB (the most the server accepts); the school's own limit
// (Admin panel → Settings) is checked by the server, which says what it is.
export const MAX_UPLOAD = 15 * 1024 * 1024;
export function readFile(file) {
  return new Promise((resolve, reject) => {
    if (file.size > MAX_UPLOAD) return reject(new Error(`${file.name} is larger than 15 MB.`));
    const r = new FileReader();
    r.onload = () => resolve({ name: file.name, type: file.type, data: String(r.result).split(',')[1] || '' });
    r.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    r.readAsDataURL(file);
  });
}

// "Due in 3 days", "Due today 11:59 PM", "2 days overdue" for a local 'YYYY-MM-DDTHH:MM'.
export function dueText(dueAt, verb = 'Due') {
  if (!dueAt) return 'No due date';
  const now = new Date();
  const due = new Date(`${dueAt}:00`);
  const days = Math.round((new Date(due.getFullYear(), due.getMonth(), due.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
  const time = due.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' });
  if (due < now) return days === 0 ? `${verb} today ${time} (passed)` : `${-days} day${days === -1 ? '' : 's'} overdue`;
  if (days === 0) return `${verb} today ${time}`;
  if (days === 1) return `${verb} tomorrow ${time}`;
  if (days < 7) return `${verb} ${due.toLocaleDateString('en-PH', { weekday: 'long' })} ${time}`;
  return `${verb} ${fmtDateTime(dueAt)}`;
}

// Small helpers for both sites: escaped templates, the server, formatting, pop-ups, files.
class Raw { constructor(s) { this.s = s; } }
export const raw = (s) => new Raw(s);
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escape = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);
const render = (v) => (v == null || v === false || v === true ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(render).join('') : escape(v));
// Values put in a template are escaped unless they come from html`` or raw().
export const html = (parts, ...values) => new Raw(parts.reduce((out, p, i) => out + render(values[i - 1]) + p));
export function mount(el, content) {
  el.innerHTML = render(content);
  // Each cell carries its column heading, so a phone can show a row as a card.
  for (const t of el.querySelectorAll('table.table')) {
    const heads = [...t.querySelectorAll('thead th')].map((h) => h.textContent.trim());
    for (const row of t.querySelectorAll('tbody tr')) [...row.children].forEach((c, i) => { if (heads[i]) c.dataset.label = heads[i]; });
  }
}
export const $ = (sel, root = document) => root.querySelector(sel);

export async function api(method, path, body) {
  let res;
  try {
    res = await fetch(path, { method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : method === 'GET' ? {} : { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  } catch { throw new Error('No connection. Check your internet and try again.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: res.status });
  return data;
}
export const get = (p) => api('GET', p);
export const post = (p, b) => api('POST', p, b);
export const put = (p, b) => api('PUT', p, b);

const peso = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
export const money = (n) => peso.format(Number(n) || 0);
export const short = (n) => (n >= 1e6 ? `₱${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `₱${Math.round(n / 1e3)}k` : `₱${Math.round(n)}`);
export const date = (v, opts = { month: 'short', day: 'numeric', year: 'numeric' }) => (v ? new Date(v.length === 10 ? `${v}T00:00:00` : v).toLocaleDateString('en-PH', opts).replace(/ /g, '\u00a0') : '');
export const stamp = (v) => (v ? `${date(v)}, ${new Date(v).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })}` : '');
export const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

let toastTimer;
export function toast(message, bad = false) {
  let el = $('#toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.append(el); }
  el.setAttribute('role', bad ? 'alert' : 'status');
  el.className = bad ? 'show bad' : 'show';
  el.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, bad ? 7000 : 3500);
}
// A pop-up with a form. `save` gets the form's values; what it throws is shown inside the pop-up.
export function ask({ title, body, button = 'Save', danger = false, save }) {
  const d = document.createElement('dialog');
  mount(d, html`<form method="dialog"><h2>${title}</h2>${body}<p class="form-error" role="alert" hidden></p><div class="actions end"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn ${danger ? 'danger' : ''}">${button}</button></div></form>`);
  document.body.append(d);
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) d.close(); });
  $('form', d).addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = $('.btn:not(.ghost)', d);
    b.disabled = true;
    try { await save(values(e.target), e.target); d.close(); } catch (err) { const p = $('.form-error', d); p.hidden = false; p.textContent = err.message; } finally { b.disabled = false; }
  });
  d.showModal();
}
export const values = (form) => Object.fromEntries([...new FormData(form)].filter(([, v]) => !(v instanceof File)));

// A chosen file as base64. Large photos are made smaller first, so they pass on a slow connection.
export async function readFile(file) {
  let blob = file;
  if (/^image\/(jpeg|png)$/.test(file.type) && file.size > 1.2e6) {
    const img = await createImageBitmap(file);
    const k = Math.min(1, 1800 / Math.max(img.width, img.height));
    const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    blob = await new Promise((r) => { c.toBlob(r, 'image/jpeg', 0.82); });
  }
  if (blob.size > 5 * 1024 * 1024) throw new Error('The file is larger than 5 MB.');
  const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error('The file could not be read.')); r.readAsDataURL(blob); });
  return { name: file.name, data };
}

// What each person chose for reading comfort, kept in this browser only.
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } } };
export { store };
export function applyDisplay() {
  const r = document.documentElement;
  r.dataset.text = store.get('eboss.text') || '';
  r.dataset.contrast = store.get('eboss.contrast') || '';
  r.dataset.theme = store.get('eboss.theme') || '';
}
export function toggleDisplay(kind) {
  const on = { text: 'large', contrast: 'high', theme: 'dark' }[kind];
  store.set(`eboss.${kind}`, store.get(`eboss.${kind}`) === on ? '' : on);
  applyDisplay();
}
applyDisplay();

export const badge = (s, tone, label) => html`<span class="badge ${tone}">${label ?? s}</span>`;
// The processing clock, in words as well as colour.
export function clockText(c, closed = false) {
  if (!c) return html`<span class="muted">Not started</span>`;
  const day = (n) => `${n} working day${n === 1 ? '' : 's'}`;
  const words = !c.running ? `${c.used} of ${day(c.limit)} used` : c.left < 0 ? `${day(-c.left)} over the limit` : c.left === 0 ? 'Due today' : `${day(c.left)} left`;
  return html`<span class="clock ${c.level}"><span class="meter" aria-hidden="true"><i style="width:${Math.min(100, Math.round((c.used / c.limit) * 100))}%"></i></span>${words}${c.running || closed ? '' : ' (paused)'}</span>`;
}
export const feeTable = (as) => html`<table class="fees"><tbody>${[...as.items, ...(as.adjustments || [])].map((i) => html`<tr><th scope="row">${i.label}${i.basis && html`<small>${i.basis}</small>`}</th><td>${money(i.amount)}</td></tr>`)}</tbody><tfoot><tr><th scope="row">Total</th><td>${money(as.total)}</td></tr></tfoot></table>`;
export const select = (name, options, value = '', extra = '') => html`<select name="${name}" ${raw(extra)}>${options.map(([v, l]) => html`<option value="${v}" ${v === value ? raw('selected') : ''}>${l}</option>`)}</select>`;
export const guard = (fn) => async (...a) => { try { await fn(...a); } catch (err) { toast(err.message, true); } };
export const timeline = (list) => html`<ol class="timeline">${[...list].reverse().map((h) => html`<li><b>${h.action}</b><span class="muted">${stamp(h.at)}${h.office ? `, ${h.office}` : ''}</span>${h.note && html`<p>${h.note}</p>`}</li>`)}</ol>`;

// Forms & downloads: the forms and files a system gives its people, kept in Document circulation
// (server/forms.js). Each app adds one sidebar item for it (route /forms); the ATLAS home shows its
// school-wide forms on the home page, and the public ones on its signed-out Forms page. Only the
// current published version is listed; earlier versions are for the people who keep the forms.
import { api } from './api.js';
import { html, mount, fmtDate, fmtSize } from './ui.js';
import { icon } from './icons.js';
import { pageHead } from './shell.js';

// The styles of these pages and of Document circulation (public/css/forms.css), loaded once.
export function formsCss() {
  if (document.getElementById('forms-css')) return;
  document.head.append(Object.assign(document.createElement('link'), { id: 'forms-css', rel: 'stylesheet', href: '/css/forms.css' }));
}

const KIND = [
  [['pdf'], 'filePdf', 'PDF'], [['doc', 'docx', 'dot', 'dotx', 'odt', 'ott', 'rtf'], 'file', 'Word'], [['xls', 'xlsx', 'xlt', 'xltx', 'ods', 'ots'], 'table', 'Spreadsheet'],
  [['ppt', 'pptx', 'pps', 'ppsx', 'pot', 'potx', 'odp', 'otp'], 'slides', 'Slides'], [['jpg', 'jpeg', 'png', 'gif', 'webp', 'tif', 'tiff', 'bmp', 'heic', 'heif'], 'image', 'Picture'], [['zip'], 'box', 'ZIP'],
];
export const kindOf = (ext) => KIND.find(([exts]) => exts.includes(ext)) || [[], 'file', String(ext || '').toUpperCase()];
const day = (iso) => fmtDate(String(iso || '').slice(0, 10));

// One list of forms, by category. href(form) → where its Download button goes.
export function formGroups(categories, href) {
  return html`${categories.map((c) => html`<section class="card form-group" data-group>
    <h2 class="form-group-title">${c.name}</h2>
    <ul class="form-list">${c.forms.map((f) => {
      const [, ic, kind] = kindOf(f.ext);
      return html`<li class="form-item" data-form="${f.id}" data-text="${`${f.title} ${f.code} ${f.tag || ""} ${f.description} ${c.name}`.toLowerCase()}">
        <span class="form-ic" aria-hidden="true">${icon(ic, 20)}</span>
        <span class="grow"><strong class="form-title">${f.title}</strong>${f.code ? html` <span class="form-code">${f.code}</span>` : ''}
          ${f.description ? html`<small class="form-desc">${f.description}</small>` : ''}
          <small class="muted form-meta">Updated ${day(f.updatedAt)} · ${kind} · ${fmtSize(f.size)}</small></span>
        <a class="btn sm" href="${href(f)}" download aria-label="Download ${f.title}">${icon('download', 15)} Download</a>
      </li>`;
    })}</ul></section>`)}`;
}

// A search box over the lists (by title, form code, description or category).
export function wireSearch(root) {
  const input = root.querySelector('[data-form-search]');
  input?.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    let shown = 0;
    root.querySelectorAll('[data-group]').forEach((g) => {
      let n = 0;
      g.querySelectorAll('[data-form]').forEach((li) => {
        const hit = !q || li.dataset.text.includes(q);
        li.hidden = !hit;
        n += hit;
      });
      g.hidden = !n;
      shown += n;
    });
    const none = root.querySelector('[data-form-none]');
    if (none) none.hidden = Boolean(shown);
  });
}

// ----- "Get the form": a form a screen asks for, by its tag (shared/form-catalog.js) -----
// formLink('T-10') gives a small placeholder; once it is on the page it asks the server for the form
// (GET /api/forms/by-tag/:tag) and becomes "Get the form" (the current published version, downloaded),
// or "Form not uploaded yet (ask the … office)" while the school has not uploaded it, or nothing at all
// when the form is not for this person. Screens name forms by tag, never by title.
const tagCache = new Map(); // tag → Promise of the answer (or null), for a minute
const CACHE_MS = 60000;
function lookUp(tag) {
  const hit = tagCache.get(tag);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.p;
  const p = api.get(`/api/forms/by-tag/${encodeURIComponent(tag)}`).catch(() => null);
  tagCache.set(tag, { at: Date.now(), p });
  return p;
}
async function resolveLink(el) {
  el.dataset.resolved = '1';
  const f = await lookUp(el.dataset.formTag);
  if (!el.isConnected) return;
  if (!f) {
    el.hidden = true;
    return;
  }
  const label = el.dataset.formLabel || 'Get the form';
  const lead = el.dataset.formLead ? html`<span class="form-get-lead">${el.dataset.formLead}</span> ` : '';
  mount(el, f.available
    ? html`${lead}<a class="form-get-link" href="${f.url}" download title="${f.title}${f.code ? ` · ${f.code}` : ''} · version ${f.version}" aria-label="${label}: ${f.title}">${icon('download', 14)} ${label}</a>`
    : html`${lead}<span class="form-get-none" title="${f.title}">${icon('file', 14)} ${f.message}</span>`);
  el.dataset.state = f.available ? 'available' : 'waiting';
}
let watching = false;
function watchFormLinks() {
  if (watching || typeof MutationObserver === 'undefined') return;
  watching = true;
  const scan = () => document.querySelectorAll('[data-form-tag]:not([data-resolved])').forEach(resolveLink);
  new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
  queueMicrotask(scan);
}
// tag: the form's tag; label: the link's words (default "Get the form"); lead: words before it
// ("Enrollment form:"), shown only with it; block: on a line of its own.
export function formLink(tag, { label = '', lead = '', block = false } = {}) {
  if (!tag) return '';
  formsCss();
  watchFormLinks();
  return html`<span class="form-get${block ? ' form-get-block' : ''}" data-form-tag="${tag}" ${label ? html`data-form-label="${label}"` : ''} ${lead ? html`data-form-lead="${lead}"` : ''} aria-live="polite"></span>`;
}
// After uploading a form, the links show it at once.
export const forgetFormLinks = () => tagCache.clear();

// The page: /forms in Learn, Academic, People, Finance and Tools. moduleId: shared/forms.js FORM_MODULES.
export async function formsView(el, moduleId) {
  formsCss();
  const d = await api.get(`/api/forms?module=${encodeURIComponent(moduleId)}`);
  mount(el, html`${pageHead('Forms & downloads', `The forms and files ${d.moduleName} gives you, always the latest version. Download one, fill it in, and hand it in where it says.`)}
    ${d.total ? html`<div class="toolbar"><input type="search" data-form-search placeholder="Search forms…" aria-label="Search forms" /></div>
      <div class="form-groups">${formGroups(d.categories, (f) => `/api/forms/${f.id}/file`)}</div>
      <p class="muted" data-form-none hidden>No form matches.</p>`
    : html`<div class="card empty">${icon('folder', 40)}<h2>No forms here yet</h2><p>When the office that keeps ${d.moduleName}'s forms publishes one for you, it shows here.</p></div>`}`);
  wireSearch(el);
}

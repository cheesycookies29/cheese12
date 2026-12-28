import { html, mount, get, date, $, guard } from './ui.js';
const app = $('#app');
const no = decodeURIComponent(location.pathname.split('/')[2] || '');
const TONE = { active: ['ok', 'Valid'], closed: ['muted', 'Business closed'], expired: ['bad', 'Expired'], suspended: ['bad', 'Suspended'], revoked: ['bad', 'Revoked'], replaced: ['warn', 'Replaced by a newer permit'], retired: ['muted', 'Business closed'] };
guard(async () => {
  const { lgu } = await get('/api/public/config');
  const p = no ? await get(`/api/public/verify/${encodeURIComponent(no)}`) : null;
  const [tone, label] = TONE[p?.status] || [];
  mount(app, html`<div class="proto">Prototype with fictional data. Not an official government site.</div><div class="weave" aria-hidden="true"></div>
  <main class="narrow"><h1>Check a permit</h1><p class="muted">${lgu.name}, ${lgu.province}</p>
  <form id="f" class="inline-form"><label>Permit number<input name="no" value="${no}" placeholder="BP-2026-00001" required></label><button class="btn">Check</button></form>
  ${p && !p.found ? html`<div class="result bad"><h2>No permit has this number</h2><p>Check the number on the permit. If it matches, report the permit to the BPLO at the ${lgu.hall}.</p></div>` : ''}
  ${p?.found ? html`<div class="result ${tone}"><h2>${label}</h2><p class="biz-name">${p.name}</p><dl class="facts"><div><dt>Number</dt><dd>${p.no}</dd></div><div><dt>Line of business</dt><dd>${p.lines}</dd></div><div><dt>Barangay</dt><dd>${p.barangay}</dd></div><div><dt>Issued</dt><dd>${date(p.issuedAt)}</dd></div>${p.validUntil && html`<div><dt>Valid until</dt><dd>${date(p.validUntil)}</dd></div>`}</dl></div>` : ''}
  <p class="muted">Only these details are public. The owner's name and contact details are not shown.</p><p><a href="/">Go to the permit portal</a></p></main>`);
  $('#f').addEventListener('submit', (e) => { e.preventDefault(); location.href = `/verify/${encodeURIComponent(e.target.no.value.trim().toUpperCase())}`; });
})();

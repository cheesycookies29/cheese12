// Document routing and attachments (FMIS PL-55, PL-117; server/finance-routing.js):
//  - docFolder: the panel on a PR, PO, ORS/BURS and DV (and the folder page of an IAR or a
//    liquidation report): where the papers are now, the routing log with Received / Forward / File,
//    the document's files, the earlier documents' files (read-only), and on a voucher the required
//    attachments for its transaction type.
//  - boxCChecklist: the same list inside the Box C window, with the reason when one is missing.
//  - trackingView: Document tracking, where each document is and how long each office had it.
//  - routingSettingsTab: Finance settings → Routing & attachments.
//  - routingSlip: the routing slip printed under the voucher.
import { api } from '../../api.js';
import { ctx, pageHead } from '../../shell.js';
import { icon } from '../../icons.js';
import { html, mount, modal, toast, formData, option, fmtDateTime, fmtSize, badge, confirmDialog, readFile, downloadFile, toCsv } from '../../ui.js';
import { ATTACH_ACCEPT, RECORDS, heldFor } from '/shared/finance-routing.js';
import { can, clickableRows, linesTable, wireLines, readLines, trackChanges, shownNote } from '../state.js';

const ACTION = { received: 'Received', forwarded: 'Sent', filed: 'Filed' };
const when = (iso) => fmtDateTime(iso);

// ----- The panel on a document -----
export async function docFolder(el, kind, id) {
  const box = document.createElement('div');
  box.className = 'doc-folder';
  el.append(box);
  const draw = async (f) => {
    const data = f || (await api.get(`/api/finance/folder/${kind}/${id}`));
    mount(box, folderHtml(data));
    wireFolder(box, data, draw);
  };
  try {
    await draw();
  } catch (err) {
    mount(box, html`<p class="muted small">${err.message}</p>`);
  }
}

// A document with no screen of its own (an IAR, a liquidation report): its folder as a page.
export async function folderView(el, params) {
  const f = await api.get(`/api/finance/folder/${params.kind}/${params.id}`);
  const back = f.earlier[0] ? [`${f.earlier[0].link}`, f.earlier[0].name] : ['/tracking', 'Document tracking'];
  mount(el, html`${pageHead(html`${f.name} ${badge(f.status, f.closed ? 'gray' : 'blue')}`, `${f.kindLabel} · ${f.what}${f.officeName && f.officeName !== '—' ? ` · ${f.officeName}` : ''}`, '', back)}`);
  await docFolder(el, params.kind, params.id);
}

function whereHtml(f) {
  const w = f.where;
  if (!w) return html`<p class="muted small route-none">No office has logged this document yet. The office that has the papers says <strong>Received</strong>.</p>`;
  const late = w.overdue ? html` ${badge(`Over ${f.overdueDays} day${f.overdueDays === 1 ? '' : 's'}`, 'red')}` : '';
  if (w.state === 'transit') return html`<div class="route-now transit">${icon('truck', 18)}<p>On its way to the <strong>${w.officeName}</strong> from the ${w.fromName}, sent ${when(w.since)} by ${w.by} (${w.held} ago)${late}. <span class="muted">Not yet received.</span></p></div>`;
  if (w.state === 'filed') return html`<div class="route-now filed">${icon('checkCircle', 18)}<p>Filed at the <strong>${w.officeName}</strong>, ${when(w.since)} by ${w.by}.</p></div>`;
  return html`<div class="route-now">${icon('inbox', 18)}<p>With the <strong>${w.officeName}</strong> since ${when(w.since)}, received by ${w.by}: <strong>${w.held}</strong>${late}.</p></div>`;
}

function fileRow(a, { readOnly = false } = {}) {
  return html`<li class="${a.superseded ? 'superseded' : ''}">
    <span class="file-ico">${icon(a.ext === 'pdf' ? 'filePdf' : ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(a.ext) ? 'image' : 'file', 18)}</span>
    <div class="file-main"><a href="${a.url}" download>${a.label}</a>${a.superseded ? html` ${badge('Superseded', 'gray')}` : ''}
      <small>${a.name} · ${fmtSize(a.size)} · ${when(a.at)} · ${a.by}</small>
      ${a.note ? html`<small class="file-note">Note: ${a.note}</small>` : ''}
      ${a.superseded ? html`<small class="file-note">Superseded ${when(a.superseded.at)} by ${a.superseded.by}: ${a.superseded.reason}</small>` : ''}</div>
    <span class="file-acts">${a.inline ? html`<a class="btn sm ghost" href="${a.url}?view=1" target="_blank" rel="noopener">${icon('eye', 14)} View</a>` : ''}
      ${!readOnly && a.canRemove ? html`<button type="button" class="btn sm ghost danger" data-fa="remove" data-id="${a.id}">${icon('trash', 14)} Remove</button>` : ''}
      ${!readOnly && a.canSupersede ? html`<button type="button" class="btn sm ghost" data-fa="supersede" data-id="${a.id}">Mark superseded</button>` : ''}</span>
  </li>`;
}

function checklistHtml(c, boxC) {
  return html`<ul class="req-list">${c.items.map((i) => html`<li class="${i.met ? 'met' : i.required ? 'missing' : 'optional'}">
      <span class="req-mark" aria-hidden="true">${i.met ? icon('checkCircle', 16) : icon(i.required ? 'alert' : 'circle', 16)}</span>
      <div><span>${i.label}</span> <small class="muted">${i.required ? 'required' : 'if applicable'}</small>
        <small>${i.met ? (i.ref ? `In ATLAS: ${i.ref}` : i.files.map((x) => `${x.name} (${x.from})`).join('; ')) : i.record ? `${RECORDS[i.record]}, or a file` : 'Missing'}</small></div>
      <span class="sr-only">${i.met ? 'attached' : 'missing'}</span></li>`)}</ul>
    ${boxC ? html`<p class="small ${boxC.missing.length ? 'route-warn' : 'muted'}">Box C, ${when(boxC.at)} by ${boxC.by}: ${boxC.missing.length ? html`certified with ${boxC.missing.length} required attachment${boxC.missing.length === 1 ? '' : 's'} missing (${boxC.missing.join('; ')}); the voucher prints them as lacking.${boxC.reason ? html` Reason: <em>${boxC.reason}</em>` : ''}` : 'every required attachment was there.'}</p>` : ''}`;
}

function folderHtml(f) {
  const mineTransit = f.where?.state === 'transit' && f.offices.find((o) => o.code === f.where.office && o.receive);
  return html`
    ${f.checklist ? html`<section class="card req-card"><div class="card-head"><h2>${icon('clipboard', 18)} Required attachments</h2><small class="muted">${f.checklist.typeLabel}</small></div>
      ${checklistHtml(f.checklist, f.boxCCheck)}
      ${!f.boxCCheck && !f.checklist.askReason ? html`<p class="muted small">Box C shows this list. Asking the accountant for a reason when one is missing is switched off (Finance settings → Routing & attachments).</p>` : ''}</section>` : ''}
    <div class="cols folder-cols">
      <section class="card routing-card">
        <div class="card-head"><h2>${icon('clock', 18)} Routing</h2><div class="actions">
          ${f.canReceive && !mineTransit ? html`<button type="button" class="btn sm" data-fa="receive">${icon('inbox', 14)} Received…</button>` : ''}
          ${f.canForward ? html`<button type="button" class="btn sm" data-fa="forward">${icon('truck', 14)} ${f.where?.state === 'transit' ? 'Send elsewhere…' : 'Forward…'}</button>` : ''}
          ${f.canFile ? html`<button type="button" class="btn sm ghost" data-fa="file">File</button>` : ''}</div></div>
        ${whereHtml(f)}
        ${mineTransit ? html`<div class="route-receive"><button type="button" class="btn primary" data-fa="receive-here" data-office="${mineTransit.code}">${icon('inbox', 16)} Received at the ${mineTransit.name}</button><span class="muted small">Records today's date and time, and your name.</span></div>` : ''}
        ${f.entries.length ? html`<ol class="timeline route-log">${f.entries.map((e) => html`<li class="${e.action}"><strong>${ACTION[e.action]}</strong> ${e.action === 'forwarded' ? html`from the ${e.officeName} to the <strong>${e.toName}</strong>` : html`at the ${e.officeName}`}
            <small>${when(e.at)} · ${e.by}</small>${e.remarks ? html`<span class="route-remarks">${e.remarks}</span>` : ''}</li>`)}</ol>` : ''}
        ${f.stops.length ? html`<details class="route-stops"><summary>Time with each office</summary><table class="table compact"><thead><tr><th>Office</th><th>Received</th><th>Time there</th></tr></thead>
          <tbody>${f.stops.map((s) => html`<tr><td>${s.officeName}</td><td class="nowrap">${when(s.receivedAt)}</td><td>${heldFor(s.hours)}${s.leftAt ? '' : s.filed ? '' : html` <small class="muted">(still there)</small>`}</td></tr>`)}</tbody></table></details>` : ''}
      </section>
      <section class="card files-card">
        <div class="card-head"><h2>${icon('paperclip', 18)} Attachments</h2>${f.canAttach ? html`<button type="button" class="btn sm primary" data-fa="attach">${icon('upload', 14)} Add file</button>` : ''}</div>
        ${f.files.length ? html`<ul class="file-list">${f.files.map((a) => fileRow(a))}</ul>` : html`<p class="muted small">No files on this ${f.kindLabel.toLowerCase()} yet.</p>`}
        ${f.earlier.length ? html`<h3 class="files-sub">From earlier documents</h3>${f.earlier.map((g) => html`<div class="file-group"><p><a href="#${g.link}">${g.name}</a> <small class="muted">${g.kindLabel} · ${g.status}</small></p>
          ${g.files.length ? html`<ul class="file-list">${g.files.map((a) => fileRow(a, { readOnly: true }))}</ul>` : html`<p class="muted small">No files.</p>`}</div>`)}` : ''}
        ${f.later.length ? html`<h3 class="files-sub">Later documents</h3><ul class="later-list">${f.later.map((x) => html`<li><a href="#${x.link}">${x.name}</a> <small class="muted">${x.status}${x.files ? ` · ${x.files} file${x.files === 1 ? '' : 's'}` : ''}</small></li>`)}</ul>` : ''}
        <p class="muted small">Files are copies for seeing at every step. The signed paper documents are still the official ones for COA.</p>
      </section>
    </div>`;
}

function officeOptions(list, selected, blank = '') {
  return html`${blank ? option('', blank, !selected) : ''}${list.map((o) => option(o.code, o.name, o.code === selected))}`;
}

function wireFolder(box, f, draw) {
  const base = `/api/finance/folder/${f.kind}/${f.id}`;
  const run = async (fn, msg) => {
    const out = await fn();
    toast(msg);
    ctx.refreshBadges?.();
    await draw(out);
  };
  const holder = f.where && f.where.state !== 'transit' ? f.where.office : null;
  const remarks = html`<label class="field"><span>Remarks (optional)</span><input name="remarks" maxlength="300" /></label>`;
  // One handler, replaced on each redraw (a listener added per redraw would open each dialog again).
  box.onclick = async (e) => {
    const b = e.target.closest('[data-fa]');
    if (!b) return;
    const act = b.dataset.fa;
    if (act === 'receive-here') {
      b.disabled = true;
      try {
        await run(() => api.post(`${base}/receive`, { office: b.dataset.office }), 'Received.');
      } catch (err) {
        toast(err.message, 'error');
        b.disabled = false;
      }
    } else if (act === 'receive') {
      const mine = f.offices.filter((o) => o.receive && o.code !== holder);
      modal({
        title: `Received: ${f.name}`, submitLabel: 'Received',
        body: html`<label class="field"><span>Received at</span><select name="office" required>${officeOptions(mine, f.where?.state === 'transit' ? f.where.office : mine[0]?.code)}</select><span class="hint">The date and time are the server's, and your name is recorded.</span></label>${remarks}`,
        onSubmit: (form) => run(() => api.post(`${base}/receive`, formData(form)), 'Received.'),
      });
    } else if (act === 'forward') {
      const from = !f.where ? f.offices.filter((o) => o.mine) : [];
      const fromCode = f.where?.state === 'transit' ? f.where.from : holder;
      modal({
        title: `Forward ${f.name}`, submitLabel: 'Forward',
        body: html`${from.length ? html`<label class="field"><span>From</span><select name="from" required>${officeOptions(from, from[0]?.code)}</select></label>` : html`<p class="muted small">From the ${f.offices.find((o) => o.code === fromCode)?.name || fromCode}.</p>`}
          <label class="field"><span>To</span><select name="to" required>${officeOptions(f.offices.filter((o) => o.code !== fromCode), '', 'Pick the office…')}</select><span class="hint">That office says Received when the papers reach it.</span></label>${remarks}`,
        onSubmit: (form) => run(() => api.post(`${base}/forward`, formData(form)), 'Sent.'),
      });
    } else if (act === 'file') {
      modal({ title: `File ${f.name}`, submitLabel: 'File', body: html`<p class="muted small">The end of its route: it is kept at the ${f.where.officeName}.</p>${remarks}`, onSubmit: (form) => run(() => api.post(`${base}/file`, formData(form)), 'Filed.') });
    } else if (act === 'attach') {
      attachDialog(f, base, run);
    } else if (act === 'remove') {
      const a = f.files.find((x) => x.id === b.dataset.id);
      if (await confirmDialog(`Remove ${a.label} (${a.name})? It is a draft, so the file is deleted.`, { confirmLabel: 'Remove' })) {
        try {
          await run(() => api.del(`/api/finance/attachments/${a.id}`), 'Removed.');
        } catch (err) {
          toast(err.message, 'error');
        }
      }
    } else if (act === 'supersede') {
      const a = f.files.find((x) => x.id === b.dataset.id);
      modal({
        title: `Mark ${a.label} superseded`, submitLabel: 'Mark superseded',
        body: html`<p class="muted small">The file stays on the document, marked superseded, and no longer counts for the required attachments. Add the right file separately.</p><label class="field"><span>Reason</span><input name="reason" required maxlength="300" placeholder="e.g. Replaced by the signed copy" /></label>`,
        onSubmit: (form) => run(() => api.post(`/api/finance/attachments/${a.id}/supersede`, formData(form)), 'Marked superseded.'),
      });
    }
  };
}

function attachDialog(f, base, run) {
  const { form } = modal({
    title: `Add a file to ${f.name}`, submitLabel: 'Add file',
    body: html`<label class="field"><span>What is it?</span><select name="reqId">${f.requirements.map((r) => option(r.id, r.label))}<option value="">Something else (type its name)</option></select></label>
      <label class="field" data-other hidden><span>Name of the document</span><input name="label" maxlength="200" placeholder="e.g. Certificate of warranty" /></label>
      <label class="field"><span>File</span><input type="file" name="file" required accept="${ATTACH_ACCEPT}" /><span class="hint">A PDF, a picture or an office document, at most ${f.maxUploadMb} MB. Programs, web pages and files with macros are refused.</span></label>
      ${f.noteNeeded ? html`<label class="field"><span>Why is it added now?</span><input name="note" required maxlength="300" placeholder="e.g. The supplier's official receipt, after payment" /><span class="hint">The voucher is certified (Box C): files added after it say why.</span></label>` : html`<label class="field"><span>Note (optional)</span><input name="note" maxlength="300" /></label>`}`,
    async onSubmit(fm) {
      const v = formData(fm);
      const picked = fm.querySelector('[name=file]').files[0];
      if (!picked) throw new Error('Choose a file.');
      if (picked.size > f.maxUploadMb * 1024 * 1024) throw new Error(`${picked.name} is larger than ${f.maxUploadMb} MB. Scan it at a lower resolution, or split it.`);
      const label = v.reqId ? f.requirements.find((r) => r.id === v.reqId)?.label : v.label.trim();
      if (!label) throw new Error('Type the name of the document.');
      const file = await readFile(picked);
      await run(() => api.post(`${base}/attachments`, { reqId: v.reqId, label, note: v.note || '', file: { name: file.name, data: file.data } }), 'File added.');
    },
  });
  const sel = form.querySelector('[name=reqId]');
  const other = form.querySelector('[data-other]');
  const sync = () => (other.hidden = Boolean(sel.value));
  sel.addEventListener('change', sync);
  sync();
}

// ----- Box C: the list inside the certification window -----
export async function boxCChecklist(dvId) {
  let f;
  try {
    f = await api.get(`/api/finance/folder/dv/${dvId}`);
  } catch (err) {
    // Never certify without seeing that the list could not be checked.
    return html`<p class="notice bad" role="alert">The list of required attachments could not be loaded (${err.message}). Check the papers by hand, or close this window and try again.</p>`;
  }
  const c = f.checklist;
  if (!c) return '';
  return html`<div class="boxc-check"><p class="small"><strong>Required attachments</strong> · ${c.typeLabel}</p>${checklistHtml(c, null)}
    ${c.missing.length ? html`<label class="field"><span>${c.askReason ? 'Reason for certifying without them' : 'Reason (optional)'}</span><textarea name="missingReason" rows="2" maxlength="500" ${c.askReason ? 'required' : ''} placeholder="e.g. The signed originals are with the paper voucher"></textarea>
      <span class="hint">It is kept on the voucher and in the audit trail. Box C is not blocked, but the printed voucher leaves "supporting documents complete" unticked and lists what is lacking.</span></label>` : ''}</div>`;
}

// ----- Document tracking -----
export async function trackingView(el, _p, query) {
  const params = { kind: query.kind || '', office: query.office || '', from: query.from || '', to: query.to || '', overdue: query.overdue || '', all: query.all || '', q: query.q || '' };
  const d = await api.get(`/api/finance/tracking?${new URLSearchParams(params)}`);
  const path = (r) => r.stops.map((s) => `${s.officeName} ${s.held}${s.current ? ' (now)' : ''}`).join(' → ');
  const whereCell = (w) => (w.state === 'transit' ? html`On its way to <strong>${w.officeName}</strong>` : w.state === 'filed' ? html`Filed at ${w.officeName}` : html`<strong>${w.officeName}</strong>`);
  mount(el, html`
    ${pageHead('Document tracking', `Where each document is now, and how long each office has had it. A document with one office more than ${d.overdueDays} day${d.overdueDays === 1 ? '' : 's'} is marked.`, html`<button class="btn" id="csv">${icon('download', 16)} CSV</button>`)}
    ${d.toReceive.length ? html`<section class="card to-receive"><div class="card-head"><h2>${icon('inbox', 18)} Waiting for your office to receive</h2><small class="muted">Sent to you, not yet received</small></div>
      <div class="table-scroll"><table class="table compact"><thead><tr><th>Document</th><th>For</th><th>Sent</th><th>From</th><th></th></tr></thead>
      <tbody>${d.toReceive.map((r) => html`<tr><td class="nowrap"><a href="#${r.link}">${r.name}</a></td><td>${r.what}</td><td class="nowrap">${fmtDateTime(r.where.since)} <small class="muted">${r.where.held} ago</small></td><td>${r.where.fromName}</td>
        <td class="row-actions"><button type="button" class="btn sm primary" data-receive="${r.kind}|${r.id}|${r.where.office}">Received at the ${r.where.officeName}</button></td></tr>`)}</tbody></table></div></section>` : ''}
    <form class="toolbar" id="f">
      <select name="kind" aria-label="Document">${option('', 'Every document', !params.kind)}${d.kinds.map((k) => option(k.id, k.label, k.id === params.kind))}</select>
      <select name="office" aria-label="Office">${option('', 'Every office', !params.office)}${d.offices.map((o) => option(o.code, o.name, o.code === params.office))}</select>
      <span class="range"><label>Reached it from <input type="date" name="from" value="${params.from}" /></label><label>to <input type="date" name="to" value="${params.to}" /></label></span>
      <label><input type="checkbox" name="overdue" value="1" ${params.overdue ? 'checked' : ''} /> Waiting too long</label>
      <label><input type="checkbox" name="all" value="1" ${params.all ? 'checked' : ''} /> Filed and cancelled too</label>
      <input type="search" name="q" value="${params.q}" placeholder="Number, payee, purpose" aria-label="Search" />
    </form>
    <section class="card">${d.rows.length ? html`<div class="table-scroll"><table class="table compact tracking-table"><thead><tr><th>Document</th><th>Where now</th><th>Since</th><th>Time there</th><th>Its route so far</th></tr></thead>
      <tbody>${d.rows.map((r) => html`<tr data-href="${r.link}" class="${r.where.overdue ? 'late' : ''}"><td><a href="#${r.link}"><strong>${r.name}</strong></a><small>${r.what}</small><small class="muted">${r.docStatus}</small></td>
        <td>${whereCell(r.where)}</td><td class="nowrap">${fmtDateTime(r.where.since)}</td><td class="nowrap">${r.where.held}${r.where.overdue ? html` ${badge('Too long', 'red')}` : ''}</td><td><small>${path(r) || '—'}</small></td></tr>`)}</tbody></table></div>${shownNote(d.rows.length, d.total ?? d.rows.length, 'documents', 'longest-held')}`
      : html`<p class="muted">No document ${params.overdue ? 'is waiting too long' : 'matches'}. Documents appear here once an office says Received or Forward on them.</p>`}</section>
    ${d.summary.length ? html`<section class="card"><h2>By office</h2><div class="table-scroll"><table class="table compact"><thead><tr><th>Office</th><th class="num">With it now</th><th class="num">On its way to it</th><th class="num">Too long</th><th>Average time it keeps one</th></tr></thead>
      <tbody>${d.summary.map((s) => html`<tr><td>${s.name}</td><td class="num">${s.holding}</td><td class="num">${s.incoming}</td><td class="num">${s.overdue ? html`<strong class="route-warn">${s.overdue}</strong>` : 0}</td><td>${s.average ? `${s.average} (${s.done} document${s.done === 1 ? '' : 's'})` : '—'}</td></tr>`)}</tbody></table></div></section>` : ''}`);
  clickableRows(el);
  const form = el.querySelector('#f');
  const go = () => {
    const v = Object.fromEntries([...new FormData(form)].filter(([, x]) => x));
    location.hash = `#/tracking?${new URLSearchParams(v)}`;
  };
  form.addEventListener('change', go);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    go();
  });
  el.querySelectorAll('[data-receive]').forEach((b) => b.addEventListener('click', async () => {
    const [kind, id, office] = b.dataset.receive.split('|');
    b.disabled = true;
    try {
      await api.post(`/api/finance/folder/${kind}/${id}/receive`, { office });
      toast('Received.');
      ctx.refreshBadges?.();
      trackingView(el, _p, query);
    } catch (err) {
      toast(err.message, 'error');
      b.disabled = false;
    }
  }));
  // The CSV has every matching document, not only the rows on the screen.
  el.querySelector('#csv').addEventListener('click', async () => {
    const rows = d.total > d.rows.length ? (await api.get(`/api/finance/tracking?${new URLSearchParams({ ...params, limit: 10000 })}`)).rows : d.rows;
    downloadFile('document-tracking.csv', toCsv([
      ['Document', 'For', 'Status', 'Where now', 'State', 'Since', 'Hours there', 'Too long', 'Route'],
      ...rows.map((r) => [r.name, r.what, r.docStatus, r.where.officeName, r.where.state === 'transit' ? 'on its way' : r.where.state, r.where.since, Math.round(r.where.hours), r.where.overdue ? 'yes' : '', path(r)]),
    ]));
  });
}

// ----- Finance settings → Routing & attachments -----
export async function routingSettingsTab(el, tabs, tab) {
  const s = await api.get('/api/finance/routing/settings');
  const edit = can('finance.settings');
  const metBy = (v) => html`${option('', 'A file', !v)}${Object.entries(s.records).map(([k, l]) => option(k, l.replace(/^The /, 'the ').replace(/ in ATLAS.*$/, ' in ATLAS'), k === v))}`;
  const reqCols = [{ key: 'id', label: 'id', type: 'hidden' }, { key: 'label', label: 'Document', type: 'text' }, { key: 'required', label: 'Required', type: 'select', width: '120px', options: (v) => html`${option('yes', 'Required', v !== false && v !== 'no')}${option('no', 'If applicable', v === false || v === 'no')}` }, { key: 'record', label: 'Met by', type: 'select', width: '220px', options: metBy }];
  mount(el, html`
    ${pageHead('Finance settings', 'Settings that make Finance fit the school\'s accounting department.')}
    <nav class="tabs">${tabs.filter(([k]) => k === 'periods' || can('finance.settings')).map(([k, l]) => html`<a href="#/control?tab=${k}" class="${k === tab ? 'active' : ''}">${l}</a>`)}</nav>
    <form class="card" id="routing-form">
      <h2>Routing offices</h2>
      <p class="muted small">The offices a document passes through. Only the people who do that office's work (the permission) say a document was <strong>Received</strong> there, and only once it was sent to that office (or as its first entry). The responsibility centers (Funds &amp; offices) are routing offices too: anyone who can see the document sends it on from them, and the receipt there is recorded by the people chosen below.</p>
      ${linesTable('roffices', [{ key: 'code', label: 'Code', type: 'text', width: '130px' }, { key: 'name', label: 'Office', type: 'text' }, { key: 'permission', label: 'Who receives for it', type: 'select', options: (v) => html`${s.permissions.map(([p, l]) => option(p, l, p === v))}` }], s.offices, { min: 1, addLabel: 'Add office' })}
      <label class="field"><span>Who says Received for a responsibility center</span><select name="requestingPermission">${option('', 'The finance offices (anyone with Finance access)', !s.requestingPermission)}${s.permissions.map(([p, l]) => option(p, l, p === s.requestingPermission))}</select><span class="hint">The requesting offices have no list of their people in ATLAS yet, so their receipt is recorded by these.</span></label>
      <div class="grid two">
        <label class="field"><span>A document is waiting too long after (days with one office)</span><input type="number" name="overdueDays" min="1" max="60" value="${s.overdueDays}" /><span class="hint">Shown on Document tracking. Calendar days.</span></label>
        <label class="field"><span>Largest file (MB)</span><input type="number" name="maxUploadMb" min="1" max="${s.maxAllowedMb}" value="${s.maxUploadMb}" /><span class="hint">At most ${s.maxAllowedMb} MB. PDFs, pictures and office documents only.</span></label>
      </div>
      <h2>Required attachments at Box C</h2>
      <p class="muted small">The documents the Chief Accountant checks before certifying a voucher, per transaction type. The built-in lists are ATLAS's default list based on COA Circular 2012-001, to be confirmed by the Chief Accountant against the circular. "Met by" a record: the ORS, PR, RFQ, awarded abstract, PO or IAR the voucher is linked to in ATLAS counts.${s.reviewed ? ` Last saved ${fmtDateTime(s.reviewed.at)} by ${s.reviewed.by}.` : ' Not yet reviewed: these are the built-in lists.'}</p>
      <label class="check-row"><input type="checkbox" name="checkAtBoxC" ${s.checkAtBoxC ? 'checked' : ''} /> <span><strong>At Box C, ask for the reason when a required attachment is missing</strong><br /><small class="muted">On by default. The voucher can still be certified, with the reason kept on it. Off: Box C only shows the list. Either way the printed voucher lists what is lacking and leaves "supporting documents complete" unticked.</small></span></label>
      ${s.types.map(([id, label]) => html`<details class="req-type"><summary>${label} <small class="muted">${s.checklists[id].length} document${s.checklists[id].length === 1 ? '' : 's'}</small></summary>
        ${linesTable(`req-${id}`, reqCols, s.checklists[id].map((i) => ({ ...i, required: i.required ? 'yes' : 'no', record: i.record || '' })), { min: 1, addLabel: 'Add document' })}</details>`)}
      ${edit ? html`<div class="actions end"><button type="button" class="btn ghost" id="defaults">Put back the built-in lists</button><button class="btn primary">Save</button></div>` : ''}
    </form>`);
  const form = el.querySelector('#routing-form');
  trackChanges(form);
  wireLines(el, 'roffices');
  for (const [id] of s.types) wireLines(el, `req-${id}`);
  const lists = () => Object.fromEntries(s.types.map(([id]) => [id, readLines(el, `req-${id}`).filter((r) => r.label.trim()).map((r) => ({ id: r.id || undefined, label: r.label, required: r.required !== 'no', record: r.record || undefined }))]));
  const save = async (body) => {
    try {
      await api.put('/api/finance/routing/settings', body);
      toast('Saved.');
      routingSettingsTab(el, tabs, tab);
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = formData(form);
    save({ offices: readLines(el, 'roffices').filter((o) => o.code || o.name), overdueDays: Number(v.overdueDays), maxUploadMb: Number(v.maxUploadMb), checkAtBoxC: Boolean(v.checkAtBoxC), requestingPermission: v.requestingPermission || '', checklists: lists() });
  });
  el.querySelector('#defaults')?.addEventListener('click', async () => {
    if (await confirmDialog('Put back ATLAS\'s default lists of required attachments (based on COA Circular 2012-001) for every transaction type? Your changes to the lists are replaced.', { confirmLabel: 'Put back', danger: false })) save({ checklists: s.defaults });
  });
}

// ----- The routing slip, printed under the voucher -----
export async function routingSlip(kind, id) {
  let f;
  try {
    f = await api.get(`/api/finance/folder/${kind}/${id}`);
  } catch (err) {
    return html`<p class="f-small"><strong>The routing slip could not be loaded</strong> (${err.message}).</p>`;
  }
  const files = [...f.files.map((a) => ({ a, from: f.name })), ...f.earlier.flatMap((g) => g.files.map((a) => ({ a, from: g.name })))].filter((x) => !x.a.superseded);
  if (!f.entries.length && !files.length) return '';
  return html`<section class="f-routing">
    ${f.entries.length ? html`<h3 class="f-sub">Routing slip</h3><table class="f-table"><thead><tr><th>Date and time</th><th>Office</th><th>Action</th><th>By</th><th>Remarks</th></tr></thead>
      <tbody>${f.entries.map((e) => html`<tr><td class="nowrap">${fmtDateTime(e.at)}</td><td>${e.officeName}</td><td>${e.action === 'forwarded' ? `Sent to ${e.toName}` : ACTION[e.action]}</td><td>${e.by}</td><td>${e.remarks}</td></tr>`)}</tbody></table>` : ''}
    ${files.length ? html`<p class="f-small"><strong>Attachments in ATLAS:</strong> ${files.map((x) => `${x.a.label} (${x.from})`).join('; ')}.</p>` : ''}
  </section>`;
}

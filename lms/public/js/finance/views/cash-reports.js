// Cash reports (Finance → Cash reports): the Report of Checks Issued (GAM App. 35), the Report of ADA
// Issued, the ACIC (App. 39) per MDS sub-account, the Monthly Report of Disbursements (FAR No. 4) and
// the RAAF (App. 67) — each for a day, a month, a year or a range, with print, CSV and Excel. The
// server builds each report (server/finance-cash-reports.js); certifying it freezes it with the names
// of who signed and who noted it. The ACIC's layout switches stay locked until the Chief Accountant
// records the COA auditor's and the bank's written agreement.
import { api } from '../../api.js';
import { ctx, pageHead } from '../../shell.js';
import { icon } from '../../icons.js';
import { html, mount, modal, toast, formData, option, fmtDate, badge, downloadFile, toCsv } from '../../ui.js';
import { today as localDate } from '../../ui.js';
import { docCsvRows, docFileName } from '/shared/report-doc.js';
import { manilaDate } from '/shared/finance.js';
import { can, num, fundOptions, infoGrid, clickableRows } from '../state.js';

const TABS = [
  ['rci', 'Checks issued (RCI)', 'Report of Checks Issued'],
  ['radai', 'ADA issued', 'Report of ADA Issued'],
  ['acic', 'ACIC', 'Advice of Checks Issued and Cancelled'],
  ['far4', 'Disbursements (FAR 4)', 'Monthly Report of Disbursements'],
  ['raaf', 'Accountable forms (RAAF)', 'Monthly Report of Accountability for Accountable Forms'],
];
const PERIODS = { rci: ['month', 'day', 'year', 'range'], radai: ['month', 'day', 'year', 'range'], acic: ['day', 'range'], far4: ['month'], raaf: ['month'] };
const PERIOD_LABEL = { day: 'A day', month: 'A month', year: 'A year', range: 'From – to' };
const ABOUT = {
  rci: 'The disbursing officer\'s daily report to Accounting of the checks issued, per bank account: cancelled checks are shown as such and left out of the total. Certify it, and print it for signing.',
  radai: 'The payments made through LDDAP-ADA, per bank account debited, for the period.',
  acic: 'The advice to the MDS bank of the checks issued and cancelled, per MDS sub-account. Every field is filled in from the books, and the number comes from its series when you issue it. A check is advised once.',
  far4: 'Disbursements of the month for one fund, counted once: by allotment class (prior years\' payables apart) and mode of payment, with the Tax Remittance Advices issued, checked against the cash ledgers, for the Budget and Financial Accountability Reports.',
  raaf: 'Official receipt booklets: what each collecting officer had at the start of the month, received, issued and has left.',
};
const today = () => localDate();
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const cellText = (v, col) => (col?.money && typeof v === 'number' ? num(v) : typeof v === 'string' && DATE.test(v) ? fmtDate(v) : v ?? '');

// The report as tables (the screen); the print uses print.js.
export const docTables = (doc) => html`${(doc.tables || []).map((t) => html`
  ${t.title ? html`<h3 class="sub-h">${t.title}</h3>` : ''}
  ${t.rows.length ? html`<div class="table-scroll"><table class="table compact report cash-report"><thead><tr>${t.columns.map((c) => html`<th class="${c.money ? 'num' : ''}">${c.label}</th>`)}</tr></thead>
    <tbody>${t.rows.map((r) => html`<tr class="${r.cancelled ? 'cancelled' : ''}" ${r.ref?.kind === 'dv' ? html`data-href="/dvs/${r.ref.id}"` : ''}>${r.cells.map((v, i) => html`<td class="${t.columns[i]?.money ? 'num' : t.columns[i]?.wrap ? 'wrap' : ''}">${cellText(v, t.columns[i])}</td>`)}</tr>`)}</tbody>
    ${t.foot?.length ? html`<tfoot>${t.foot.map((r) => html`<tr>${r.cells.map((v, i) => html`<td class="${t.columns[i]?.money ? 'num' : ''}">${t.columns[i]?.money && typeof v === 'number' ? html`<strong>${num(v)}</strong>` : v}</td>`)}</tr>`)}</tfoot>` : ''}</table></div>`
    : html`<p class="muted">Nothing for this period.</p>`}`)}`;

export async function cashReportsView(el, _p, query) {
  const tab = TABS.some(([k]) => k === query.tab) ? query.tab : 'rci';
  const periods = PERIODS[tab];
  const q = new URLSearchParams(Object.entries({ ...query, tab: undefined }).filter(([, v]) => v !== undefined && v !== ''));
  if (!q.get('period')) {
    q.set('period', tab === 'acic' ? 'range' : 'month');
    if (tab === 'acic') {
      q.set('from', `${today().slice(0, 7)}-01`);
      q.set('to', today());
    }
  }
  const [r, collectors] = await Promise.all([
    api.get(`/api/finance/cash-reports/${tab}?${q}`).catch((err) => ({ error: err.message })),
    tab === 'raaf' ? api.get('/api/finance/collectors') : [],
  ]);
  const reload = () => cashReportsView(el, _p, query);
  const tabs = html`<nav class="tabs">${TABS.map(([k, l, t]) => html`<a href="#/cash-reports?tab=${k}" class="${k === tab ? 'active' : ''}" title="${t}">${l}</a>`)}</nav>`;
  if (r.error) {
    mount(el, html`${pageHead('Cash reports', ABOUT[tab])}${tabs}<div class="card empty">${icon('bank', 40)}<h2>${TABS.find(([k]) => k === tab)[2]}</h2><p>${r.error}</p>${can('finance.settings') ? html`<a class="btn" href="#/control?tab=banks">${icon('settings', 16)} Banks & fees</a>` : ''}</div>`);
    return;
  }
  const p = r.params;
  const cur = r.current;
  const shown = cur ? cur.doc : r.doc; // what Print, CSV and Excel give: the certified copy when there is one
  const params = new URLSearchParams(Object.entries(p).filter(([, v]) => v !== undefined && v !== ''));
  const printHref = cur ? `#/print/cashrep/${cur.id}` : `#/print/cashrep/draft?tab=${tab}&${params}`;
  const xlsxHref = cur ? `/api/finance/cash-report-versions/${cur.id}/xlsx` : `/api/finance/cash-reports/${tab}/xlsx?${params}`;
  const verb = tab === 'acic' ? 'Issue ACIC' : 'Certify';
  const officer = r.doc.certs.find((c) => c.role === 'certified');
  const noted = r.doc.certs.find((c) => c.role === 'noted');
  const choice = (name, options) => html`<select name="${name}" aria-label="${name === 'account' ? 'Bank account' : name === 'fund' ? 'Fund cluster' : 'Collecting officer'}">${options}</select>`;
  const picker = html`
    <form class="toolbar cash-toolbar" id="f"><input type="hidden" name="tab" value="${tab}" />
      ${['rci', 'radai', 'acic'].includes(tab) ? choice('account', r.accounts.map((a) => option(a.id, `${a.label} · fund ${a.fund}${a.kind === 'mds' ? ' · MDS' : ''}`, a.id === p.account))) : ''}
      ${tab === 'far4' ? choice('fund', fundOptions(p.fund)) : ''}
      ${tab === 'raaf' ? choice('collectorId', html`${option('', 'All collecting officers', !p.collectorId)}${collectors.map((c) => option(c.id, c.name, c.id === p.collectorId))}`) : ''}
      ${periods.length > 1 ? html`<select name="period" aria-label="Period">${periods.map((k) => option(k, PERIOD_LABEL[k], k === p.period))}</select>` : html`<input type="hidden" name="period" value="${periods[0]}" />`}
      <span data-for="day"><input type="date" name="date" value="${p.date || today()}" aria-label="Day" /></span>
      <span data-for="month"><input type="month" name="month" value="${p.month || today().slice(0, 7)}" aria-label="Month" /></span>
      <span data-for="year"><input type="number" name="year" value="${p.year || today().slice(0, 4)}" min="2000" max="2100" style="width:100px" aria-label="Year" /></span>
      <span data-for="range" class="range"><label>From <input type="date" name="from" value="${p.from}" /></label> <label>to <input type="date" name="to" value="${p.to}" /></label></span>
      <button class="btn">Show</button></form>`;
  const status = cur
    ? html`<div class="notice ok">${icon('checkCircle')}<p><strong>${tab === 'acic' ? `ACIC ${cur.no} issued` : 'Certified'}${cur.version > 1 ? ` (version ${cur.version})` : ''}</strong> by ${cur.certifiedBy.name} on ${fmtDate(cur.certifiedBy.date || manilaDate(cur.certifiedBy.at))}.${cur.doc.certs.find((c) => c.role === 'noted') ? ` Noted by ${cur.doc.certs.find((c) => c.role === 'noted').name}.` : ''} Print, CSV and Excel give this copy, with the names as signed.</p></div>
      ${r.changed ? html`<div class="notice">${icon('alert')}<p>The books have changed since it was certified (a check paid or cancelled, for example). The certified copy stays as it was. To report the change, certify a new version and give the reason. <a href="#/print/cashrep/draft?tab=${tab}&${params}">Print today's figures as a draft</a>.</p></div>` : ''}`
    : html`<div class="notice info">${icon('file')}<p><strong>Draft: not ${tab === 'acic' ? 'issued' : 'certified'} yet.</strong> ${tab === 'acic' ? 'The ACIC no. is given when you issue it.' : `${officer?.name || 'The certifying officer'} certifies it${noted ? `; ${noted.name || 'the head of office'} notes it` : ''}.`}${r.notOver ? ` The period is not over yet: it is ${tab === 'acic' ? 'issued' : 'certified'} once it ends (${fmtDate(r.period.to)}).` : ''}</p></div>`;
  const certifyBtn = r.canCertify && !r.notOver && !(tab === 'acic' && r.empty && !cur) ? html`<button class="btn primary" id="certify">${icon('check', 16)} ${cur ? `${tab === 'acic' ? 'Issue' : 'Certify'} a new version` : verb}</button>` : '';
  mount(el, html`
    ${pageHead('Cash reports', ABOUT[tab], html`<button class="btn" id="csv">${icon('download', 16)} CSV</button><a class="btn" href="${xlsxHref}" download>${icon('table', 16)} Excel</a><a class="btn" href="${printHref}">${icon('file', 16)} Print</a>${certifyBtn}`)}
    ${tabs}
    ${picker}
    ${status}
    <div class="card ${(r.doc.tables || []).some((t) => t.columns.length > 7) ? 'f-landscape' : ''}"><div class="card-head"><h2>${r.title}</h2><span class="muted">${r.period.label}</span></div>
      ${infoGrid(r.doc.header.filter(([k]) => k !== 'Entity name').map(([k, v]) => [k, typeof v === 'number' ? num(v) : v]))}
      ${r.doc.ledger ? html`<div class="notice ${r.doc.ledger.agrees ? 'ok' : 'bad'}">${icon(r.doc.ledger.agrees ? 'checkCircle' : 'alert')}<p>${r.doc.notes[0]}</p></div>` : ''}
      ${docTables(r.doc)}
      ${(r.doc.notes || []).slice(r.doc.ledger ? 1 : 0).map((n) => html`<p class="muted small">${n}</p>`)}
      <h3 class="sub-h">Signatures</h3>
      ${infoGrid((cur ? cur.doc : r.doc).certs.filter((c) => c.name || c.role !== 'bank').map((c) => [c.label.replace(/:$/, ''), c.name ? `${c.name} · ${c.title}` : c.title]))}
      ${tab === 'rci' || tab === 'radai' || tab === 'raaf' ? html`<p class="muted small">${noted ? 'The head of office signs as "Noted by" only, beside the officer who certifies. ' : ''}Who notes is set in Finance settings → Signatories ("Noted by" on the cashier's reports).</p>` : ''}
    </div>
    ${r.versions.length ? html`<section class="card"><h2>${tab === 'acic' ? 'Issued' : 'Certified'} for this period</h2><div class="table-scroll"><table class="table compact"><thead><tr><th>Version</th>${tab === 'acic' ? html`<th>ACIC no.</th>` : ''}<th>Certified by</th><th>Reason for the new version</th><th></th></tr></thead>
      <tbody>${r.versions.map((v) => html`<tr><td>${v.version} ${v.supersededBy ? badge('Replaced', 'gray') : badge('Current', 'green')}</td>${tab === 'acic' ? html`<td>${v.no}</td>` : ''}<td>${v.certifiedBy.name}<small>${fmtDate(v.certifiedBy.date || manilaDate(v.certifiedBy.at))}</small></td><td>${v.reason || '—'}</td><td class="row-actions"><a class="btn sm" href="#/print/cashrep/${v.id}">${icon('file', 14)} Print</a><a class="btn sm" href="/api/finance/cash-report-versions/${v.id}/xlsx" download>${icon('table', 14)} Excel</a></td></tr>`)}</tbody></table></div></section>` : ''}
    <div id="register"></div>
    ${tab === 'acic' ? html`<div id="acic-layout"></div>` : ''}`);

  clickableRows(el);
  // The period inputs that apply to the period picked.
  const f = el.querySelector('#f');
  const showPeriod = () => f.querySelectorAll('[data-for]').forEach((s) => {
    const on = s.dataset.for === f.period.value;
    s.hidden = !on;
    s.querySelectorAll('input').forEach((i) => (i.disabled = !on));
  });
  f.period?.addEventListener?.('change', showPeriod);
  showPeriod();
  f.onsubmit = (e) => {
    e.preventDefault();
    location.hash = `#/cash-reports?${new URLSearchParams(Object.entries(formData(f)).filter(([, v]) => v !== ''))}`;
  };
  el.querySelector('#csv').addEventListener('click', () => downloadFile(docFileName(shown, 'csv'), toCsv(docCsvRows(shown))));
  el.querySelector('#certify')?.addEventListener('click', () => {
    const certs = r.doc.certs.filter((c) => c.role === 'certified' || c.role === 'noted' || c.role === 'approved');
    modal({
      title: cur ? `${verb === 'Certify' ? 'Certify' : 'Issue'} a new version` : `${verb}: ${r.title}`, subtitle: `${r.period.label}${p.account ? ` · ${r.accounts.find((a) => a.id === p.account)?.label || ''}` : ''}`, submitLabel: verb,
      body: html`${officer?.text ? html`<p class="small">${officer.text}</p>` : ''}
        ${infoGrid(certs.map((c) => [c.label.replace(/:$/, ''), c.role === 'certified' && tab !== 'acic' ? `${ctx.user.name} (you)` : `${c.name || '—'} · ${c.title}`]))}
        <p class="muted small">The report is kept as it is now, with these names and titles: a reprint shows the same, even after the settings change.${tab === 'acic' ? ' The ACIC no. is taken from its series and never used again.' : ''}</p>
        ${cur ? html`<label class="field"><span>Reason for the new version</span><textarea name="reason" rows="2" required placeholder="e.g. Check 1047320 cancelled after the report was certified"></textarea><span class="hint">Version ${cur.version} stays on file, marked replaced.</span></label>` : ''}`,
      async onSubmit(form) {
        const v = await api.post(`/api/finance/cash-reports/${tab}/certify`, { ...p, reason: form.reason?.value || '' });
        toast(tab === 'acic' ? `ACIC ${v.no} issued.` : `Certified (version ${v.version}).`);
        reload();
      },
    });
  });

  // The register: everything certified of this kind (for this account), newest first.
  api.get(`/api/finance/cash-reports?${new URLSearchParams({ kind: tab, ...(p.account ? { account: p.account } : {}) })}`).then((list) => {
    const box = el.querySelector('#register');
    if (!box || !list.length) return;
    mount(box, html`<section class="card"><h2>${tab === 'acic' ? 'ACICs issued' : 'All certified reports'}${p.account ? ' for this account' : ''}</h2><div class="table-scroll"><table class="table compact"><thead><tr>${tab === 'acic' ? html`<th>ACIC no.</th>` : ''}<th>Period</th><th>Account / fund / officer</th><th>Version</th><th>Certified by</th><th class="num">Total</th><th></th></tr></thead>
      <tbody>${list.slice(0, 50).map((v) => html`<tr>${tab === 'acic' ? html`<td><strong>${v.no}</strong></td>` : ''}<td>${v.label}</td><td>${v.accountLabel}</td><td>${v.version}${v.supersededBy ? html` ${badge('Replaced', 'gray')}` : ''}</td><td>${v.certifiedBy.name}<small>${fmtDate(v.certifiedBy.date || manilaDate(v.certifiedBy.at))}</small></td><td class="num">${v.total == null ? '' : num(v.total)}</td><td class="row-actions"><a class="btn sm" href="#/print/cashrep/${v.id}">${icon('file', 14)} Print</a></td></tr>`)}</tbody></table></div></section>`);
  }).catch(() => {});

  if (tab === 'acic') acicLayout(el.querySelector('#acic-layout'), reload);
}

// The ACIC's layout: the fields CBSUA asked to remove (PL-47–PL-50), each locked until an agreement covers it.
async function acicLayout(box, reload) {
  const d = await api.get('/api/finance/acic/agreements');
  const active = d.agreements.filter((a) => !a.revoked);
  mount(box, html`<section class="card"><div class="card-head"><h2>${icon('lock', 18)} Layout of the ACIC</h2>${d.canEdit ? html`<button class="btn" id="agree">${icon('plus', 16)} Record an agreement</button>` : ''}</div>
    <p class="muted small">Every field of the ACIC (GAM Appendix 39) is prescribed: the bank matches on the ACIC no. and the NCA no., and its Received, Verified and Posted lines show that it received the advice. A field can be left off the print only after the Chief Accountant records the COA auditor's <strong>and</strong> the bank's written agreement. ACICs already issued never change.</p>
    <div class="table-scroll"><table class="table compact"><thead><tr><th>Field</th><th>On the print</th><th></th></tr></thead>
      <tbody>${d.fields.map((x) => {
        const a = x.agreementId && d.agreements.find((g) => g.id === x.agreementId);
        return html`<tr><td><strong>${x.label}</strong></td><td>${x.hidden ? html`${badge('Left off', 'amber')}<small>Under ${a?.coaRef} (COA) and ${a?.bankRef} (bank)</small>` : html`${badge('Printed', 'green')}${x.covered ? '' : html`<small>${icon('lock', 12)} Locked: no written agreement covers it</small>`}`}</td>
          <td class="row-actions">${d.canEdit ? (x.hidden ? html`<button class="btn sm" data-show="${x.key}">Print it again</button>` : html`<button class="btn sm" data-hide="${x.key}" ${x.covered ? '' : 'disabled'} title="${x.covered ? '' : 'Record the COA auditor\'s and the bank\'s written agreement first'}">Leave off</button>`) : ''}</td></tr>`;
      })}</tbody></table></div>
    ${d.agreements.length ? html`<h3 class="sub-h">Written agreements</h3><div class="table-scroll"><table class="table compact"><thead><tr><th>Fields</th><th>COA auditor</th><th>Bank</th><th>Recorded</th><th></th></tr></thead>
      <tbody>${d.agreements.map((a) => html`<tr><td>${a.fieldLabels.join('; ')}${a.note ? html`<small>${a.note}</small>` : ''}</td><td>${a.coaRef}<small>${fmtDate(a.coaDate)}${a.coaAuditor ? ` · ${a.coaAuditor}` : ''}</small></td><td>${a.bankRef}<small>${fmtDate(a.bankDate)}${a.bankName ? ` · ${a.bankName}` : ''}</small></td><td>${a.recordedBy}<small>${fmtDate(manilaDate(a.at))}</small></td>
        <td class="row-actions">${a.revoked ? html`${badge('Withdrawn', 'gray')}<small>${a.revoked.reason}</small>` : d.canEdit ? html`<button class="btn sm" data-revoke="${a.id}">Withdraw</button>` : badge('In force', 'green')}</td></tr>`)}</tbody></table></div>` : ''}</section>`);
  const act = async (fn, msg) => {
    try {
      await fn();
      toast(msg);
      reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  box.addEventListener('click', (e) => {
    const hide = e.target.closest('[data-hide]');
    const show = e.target.closest('[data-show]');
    const revoke = e.target.closest('[data-revoke]');
    if (hide) {
      const field = d.fields.find((x) => x.key === hide.dataset.hide);
      const options = active.filter((a) => a.fields.includes(field.key));
      modal({
        title: `Leave off: ${field.label}`, submitLabel: 'Leave it off',
        body: html`<label class="field"><span>Under the written agreement</span><select name="agreementId">${options.map((a) => option(a.id, `COA ${a.coaRef} (${fmtDate(a.coaDate)}) · bank ${a.bankRef} (${fmtDate(a.bankDate)})`))}</select></label><p class="muted small">ACICs issued from now on leave it off and name the agreement. The change is in the audit trail.</p>`,
        async onSubmit(form) {
          await api.put('/api/finance/acic/layout', { field: field.key, hide: true, agreementId: form.agreementId.value });
          toast(`${field.label}: left off new ACICs.`);
          reload();
        },
      });
    }
    if (show) act(() => api.put('/api/finance/acic/layout', { field: show.dataset.show, hide: false }), 'Printed again on new ACICs.');
    if (revoke) {
      modal({
        title: 'Withdraw the agreement', submitLabel: 'Withdraw',
        body: html`<label class="field"><span>Reason</span><textarea name="reason" rows="2" required></textarea></label><p class="muted small">The fields it covered are printed again on new ACICs. The agreement stays on file.</p>`,
        async onSubmit(form) {
          await api.post(`/api/finance/acic/agreements/${revoke.dataset.revoke}/revoke`, { reason: form.reason.value });
          toast('Agreement withdrawn.');
          reload();
        },
      });
    }
  });
  box.querySelector('#agree')?.addEventListener('click', () => modal({
    title: 'Record a written agreement', subtitle: 'To leave a prescribed field off the ACIC', wide: true, submitLabel: 'Record',
    body: html`<fieldset class="field"><legend>Fields the agreement allows to leave off</legend>${d.fields.map((x) => html`<label class="check-row"><input type="checkbox" name="fields" value="${x.key}" /><span>${x.label}</span></label>`)}</fieldset>
      <div class="grid two"><label class="field"><span>COA auditor's letter or memorandum no.</span><input name="coaRef" required /></label><label class="field"><span>Its date</span><input type="date" name="coaDate" required /></label>
      <label class="field span-2"><span>Auditor (name or team)</span><input name="coaAuditor" /></label>
      <label class="field"><span>Bank's letter no.</span><input name="bankRef" required /></label><label class="field"><span>Its date</span><input type="date" name="bankDate" required /></label>
      <label class="field span-2"><span>Bank and branch</span><input name="bankName" /></label>
      <label class="field span-2"><span>Note (optional)</span><input name="note" /></label></div>
      <p class="muted small">Both agreements are needed: the ACIC is the bank's document as well as the school's. Keep the letters on file; their references print on every ACIC that leaves a field off.</p>`,
    async onSubmit(form) {
      const v = formData(form);
      await api.post('/api/finance/acic/agreements', { ...v, fields: [...form.querySelectorAll('input[name=fields]:checked')].map((i) => i.value) });
      toast('Agreement recorded. The fields it covers can now be left off.');
      reload();
    },
  }));
}

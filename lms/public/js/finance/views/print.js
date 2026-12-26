// Printable forms on A4, laid out after the GAM Volume II appendices: JEV (36), ORS (11) / BURS
// (14), DV (32), PR (60), PO (61), IAR (62), RIS (63), PAR (73), ICS (59), RCD (26), LDDAP-ADA
// (42), the official receipt (AF 51) and BIR Form 2307 (certificate of creditable tax withheld); and
// the IIRUSP of COA Circular 2022-004 (semi-expendable property, on A4 landscape).
// the cash reports (cashrep: RCI, Report of ADA Issued, ACIC, FAR No. 4, RAAF) as certified, or as a draft.
import { api } from '../../api.js';
import { pageHead } from '../../shell.js';
import { icon } from '../../icons.js';
import { html, mount, fmtDate } from '../../ui.js';
import { amountInWords, APPENDIX, fundName, SEMI_ANNEX, manilaDate } from '/shared/finance.js';
import { fin, num, isStaff } from '../state.js';
import { RFQ_FORMS, RFQ_BACK } from './rfq.js';
import { routingSlip } from './routing.js';

const long = (d) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' }) : '');
const sig = (k) => fin.settings.signatories[k] || { name: '', title: '' };
const signBox = (label, who = {}, extra = '') => html`<div class="f-sign"><span class="f-label">${label}</span><span class="f-line">${who.name || ''}</span><span class="f-cap">${who.title || 'Printed name and position'}</span>${extra}</div>`;
const head = (title, appendix, { fund, no, date, extra = '' } = {}) => html`
  <div class="f-appendix">${appendix ? `Appendix ${appendix}` : ''}</div>
  <header class="f-head"><h2>${title}</h2><div class="f-entity"><span>Entity name: <strong>${fin.settings.entity.name}</strong></span>${fund ? html`<span>Fund cluster: <strong>${fund} · ${fundName(fund)}</strong></span>` : ''}</div>
  <div class="f-meta">${no !== undefined ? html`<span>No.: <strong>${no || '________'}</strong></span>` : ''}${date ? html`<span>Date: <strong>${long(date)}</strong></span>` : ''}${extra}</div></header>`;

const cancelledLine = (c) => (c ? html`<p class="f-small"><strong>CANCELLED</strong> on ${long(c.on)}: ${c.reason}${c.jevNo ? ` (JEV ${c.jevNo})` : ''}</p>` : '');

const FORMS = {
  ...RFQ_FORMS, // the RFQ and the abstract of quotations (views/rfq.js)
  async jev(id) {
    const j = await api.get(`/api/finance/journals/${id}`);
    return html`${head('Journal Entry Voucher', APPENDIX.jev, { fund: j.fund, no: j.jevNo, date: j.date, extra: html`<span>${j.journalLabel}</span>` })}
      <table class="f-table"><thead><tr><th>Responsibility center</th><th>Accounts and explanation</th><th>UACS code</th><th class="num">Debit</th><th class="num">Credit</th></tr></thead>
      <tbody>${j.lines.map((l) => html`<tr><td>${l.office}</td><td class="${l.credit ? 'indent' : ''}">${l.title}${l.cardName ? ` — ${l.cardName}` : ''}</td><td>${l.uacs}</td><td class="num">${l.debit ? num(l.debit) : ''}</td><td class="num">${l.credit ? num(l.credit) : ''}</td></tr>`)}
      <tr><td></td><td colspan="2"><em>${j.particulars}</em></td><td></td><td></td></tr></tbody>
      <tfoot><tr><td colspan="3">Total</td><td class="num">${num(j.total)}</td><td class="num">${num(j.total)}</td></tr></tfoot></table>
      <div class="f-signs">${signBox('Prepared by:', { name: j.createdBy, title: 'Accounting staff' })}${signBox('Certified correct:', sig('accountant'))}</div>`;
  },
  async ors(id) {
    const o = await api.get(`/api/finance/obligations/${id}`);
    const burs = o.form === 'BURS';
    return html`${head(burs ? 'Budget Utilization Request and Status' : 'Obligation Request and Status', burs ? APPENDIX.burs : APPENDIX.ors, { fund: o.fund, no: o.no, date: o.obligatedDate || o.date })}
      <table class="f-table f-kv"><tbody><tr><th>Payee</th><td>${o.payeeName}</td></tr><tr><th>Office</th><td>${o.officeName}</td></tr><tr><th>Address</th><td>${o.payeeAddress}</td></tr></tbody></table>
      <table class="f-table"><thead><tr><th>Responsibility center</th><th>Particulars</th><th>MFO/PAP</th><th>UACS object code</th><th class="num">Amount</th></tr></thead>
      <tbody>${o.lines.map((l, i) => html`<tr><td>${i === 0 ? o.office : ''}</td><td>${i === 0 ? o.particulars : ''}</td><td>${l.pap}</td><td>${l.uacs}</td><td class="num">${num(l.amount)}</td></tr>`)}</tbody>
      <tfoot><tr><td colspan="4">Total</td><td class="num">${num(o.lines.reduce((s, l) => s + l.amount, 0))}</td></tr></tfoot></table>
      <div class="f-signs"><div class="f-box"><strong>A.</strong> Certified: Charges to appropriation/allotment are necessary, lawful and under my direct supervision; and supporting documents valid, proper and legal.${signBox('', o.requestedBy || {})}</div>
        <div class="f-box"><strong>B.</strong> Certified: Allotment available and obligated for the purpose/adjustment necessary as indicated above.${signBox('', o.certifiedBy || sig('budget'))}</div></div>
      <h3 class="f-sub">C. Status of ${burs ? 'utilization' : 'obligation'}</h3>
      <table class="f-table"><thead><tr><th>Date</th><th>Particulars</th><th class="num">${burs ? 'Utilization' : 'Obligation'} (a)</th><th class="num">Payable (b)</th><th class="num">Payment (c)</th><th class="num">Not yet due (a−b)</th><th class="num">Due and demandable (b−c)</th></tr></thead>
      <tbody><tr><td class="nowrap">${fmtDate(o.obligatedDate || o.date)}</td><td>${o.particulars}</td><td class="num">${num(o.obligatedAmount)}</td><td class="num">${num(o.payable)}</td><td class="num">${num(o.disbursed)}</td><td class="num">${num(o.obligatedAmount - o.payable)}</td><td class="num">${num(o.payable - o.disbursed)}</td></tr></tbody></table>
      <p class="f-small">Payable: accepted deliveries for a purchase order, otherwise the amounts on disbursement vouchers.</p>`;
  },
  async dv(id) {
    // Box C ticks a statement only once certified, and never "documents complete" with a required attachment missing.
    const lacking = (x) => (x.boxCCheck ? x.boxCCheck.missing || [] : x.docsComplete === false ? ['required attachments (see the routing slip)'] : []);
    const boxCTick = (x, ok) => (x.certifiedBy && ok ? '☒' : '☐');
    const d = await api.get(`/api/finance/dvs/${id}`);
    const mode = (k) => html`<span class="f-check">${d.mode === k ? '☒' : '☐'}</span>`;
    return html`${head('Disbursement Voucher', APPENDIX.dv, { fund: d.fund, no: d.no, date: d.date })}
      <table class="f-table f-kv"><tbody>
        <tr><th>Mode of payment</th><td colspan="3">${mode('check')} MDS check &nbsp; ${mode('bank')} Commercial check &nbsp; ${mode('ada')} ADA &nbsp; ${mode('cash')} Others</td></tr>
        <tr><th>Payee</th><td>${d.payee.name}</td><th>TIN / employee no.</th><td>${d.payee.tin || ''}</td></tr>
        <tr><th>Address</th><td>${d.payee.address || ''}</td><th>ORS/BURS no.</th><td>${d.ors?.no || ''}</td></tr></tbody></table>
      <table class="f-table"><thead><tr><th>Particulars</th><th>Responsibility center</th><th>MFO/PAP</th><th class="num">Amount</th></tr></thead>
      <tbody><tr><td>${d.particulars}${d.taxes.length || d.deductions.length ? html`<div class="f-small">Gross ${num(d.gross)}${d.taxes.map((t) => html`<br />Less ${t.atc} ${t.rate}%: ${num(t.amount)}`)}${d.deductions.map((x) => html`<br />Less ${x.label}: ${num(x.amount)}`)}</div>` : ''}</td><td>${d.office}</td><td>${d.pap}</td><td class="num">${num(d.gross)}</td></tr></tbody>
      <tfoot><tr><td colspan="3">Amount due</td><td class="num">${num(d.net)}</td></tr></tfoot></table>
      <div class="f-box"><strong>A.</strong> Certified: Expenses/Cash Advance necessary, lawful and incurred under my direct supervision.${signBox('', d.boxA)}</div>
      <div class="f-box"><strong>B.</strong> Accounting Entry:
        <table class="f-table"><thead><tr><th>Account title</th><th>UACS code</th><th class="num">Debit</th><th class="num">Credit</th></tr></thead><tbody>${d.entry.map((l) => html`<tr><td class="${l.credit ? 'indent' : ''}">${l.title}</td><td>${l.uacs}</td><td class="num">${l.debit ? num(l.debit) : ''}</td><td class="num">${l.credit ? num(l.credit) : ''}</td></tr>`)}</tbody></table></div>
      <div class="f-signs"><div class="f-box"><strong>C.</strong> Certified: ${boxCTick(d, true)} Cash available ${boxCTick(d, true)} Subject to Authority to Debit Account (when applicable) ${boxCTick(d, !lacking(d).length)} Supporting documents complete and amount claimed proper.${lacking(d).length ? html`<div class="f-small"><strong>Lacking:</strong> ${lacking(d).join('; ')}.${d.boxCCheck?.reason ? html` Reason: ${d.boxCCheck.reason}` : ''}</div>` : ''}${signBox('', d.certifiedBy ? { name: d.certifiedBy.name, title: d.certifiedBy.title } : sig('accountant'), html`<span class="f-cap">Date: ${d.certifiedBy ? fmtDate(manilaDate(d.certifiedBy.at)) : ''}</span>`)}</div>
        <div class="f-box"><strong>D.</strong> Approved for payment: <em>${amountInWords(d.net)}</em>${signBox('', d.approvedBy ? { name: d.approvedBy.name, title: d.approvedBy.title } : sig('head'), html`<span class="f-cap">Date: ${d.approvedBy ? fmtDate(manilaDate(d.approvedBy.at)) : ''}</span>`)}</div></div>
      <div class="f-box"><strong>E.</strong> Receipt of payment
        <table class="f-table f-kv"><tbody><tr><th>Check/ADA no.</th><td>${d.checkNo || d.lddapNo || ''}</td><th>Date</th><td class="nowrap">${fmtDate(d.paidDate)}</td><th>Bank name and account no.</th><td>${d.payee.bankName || ''} ${d.payee.bankAccount || ''}</td></tr>
        <tr><th>Signature</th><td></td><th>Date</th><td>${d.receipt ? fmtDate(d.receipt.date) : ''}</td><th>Printed name</th><td>${d.receipt?.receivedBy || ''}</td></tr>
        <tr><th>Official receipt no. and date / other documents</th><td colspan="5">${d.receipt?.orNo || ''}</td></tr></tbody></table></div>
      <p class="f-small">JEV no.: ${d.jevNo || '________'} &nbsp; Date: ${fmtDate(d.paidDate)}</p>`;
  },
  async pr(id) {
    const p = await api.get(`/api/finance/prs/${id}`);
    return html`${head('Purchase Request', APPENDIX.pr, { fund: p.fund, no: p.no, date: p.date, extra: html`<span>Office/section: <strong>${p.officeName}</strong></span>` })}
      <table class="f-table"><thead><tr><th>Stock/property no.</th><th>Unit</th><th>Item description</th><th class="num">Quantity</th><th class="num">Unit cost</th><th class="num">Total cost</th></tr></thead>
      <tbody>${p.items.map((i) => html`<tr><td>${i.stockNo || ''}</td><td>${i.unit}</td><td>${i.description}</td><td class="num">${i.qty}</td><td class="num">${num(i.unitCost)}</td><td class="num">${num(i.amount)}</td></tr>`)}</tbody>
      <tfoot><tr><td colspan="5">Total</td><td class="num">${num(p.total)}</td></tr></tfoot></table>
      <p><strong>Purpose:</strong> ${p.purpose}</p>
      ${p.appRef ? html`<p><strong>APP reference:</strong> ${p.appRef}</p>` : ''}
      <div class="f-signs">${signBox('Requested by:', { name: p.requestedBy.name, title: p.requestedBy.title || 'Requesting officer' })}${signBox('Approved by:', p.approvedBy || sig('head'))}</div>`;
  },
  async po(id) {
    const o = await api.get(`/api/finance/pos/${id}`);
    const card = await api.get(`/api/finance/cards/${o.supplierId}`).then((c) => c.card).catch(() => ({}));
    return html`${head('Purchase Order', APPENDIX.po, { fund: o.fund, no: o.no, date: o.date, extra: html`<span>Mode of procurement: <strong>${o.mode}</strong></span>` })}
      <table class="f-table f-kv"><tbody><tr><th>Supplier</th><td>${o.supplierName}</td><th>TIN</th><td>${card.tin || ''}</td></tr><tr><th>Address</th><td colspan="3">${card.address || ''}</td></tr>
        <tr><th>Place of delivery</th><td>${o.place}</td><th>Delivery term</th><td>On or before ${long(o.deliveryDate)}</td></tr><tr><th>Payment term</th><td colspan="3">${o.paymentTerm}</td></tr>${o.appRef ? html`<tr><th>APP reference</th><td colspan="3">${o.appRef}</td></tr>` : ''}</tbody></table>
      <p class="f-small">Gentlemen: Please furnish this office the following articles subject to the terms and conditions contained herein:</p>
      <table class="f-table"><thead><tr><th>Stock/property no.</th><th>Unit</th><th>Description</th><th class="num">Quantity</th><th class="num">Unit cost</th><th class="num">Amount</th></tr></thead>
      <tbody>${o.items.map((i) => html`<tr><td>${i.stockNo || ''}</td><td>${i.unit}</td><td>${i.description}</td><td class="num">${i.qty}</td><td class="num">${num(i.unitCost)}</td><td class="num">${num(i.amount)}</td></tr>`)}</tbody>
      <tfoot><tr><td colspan="5">(Total amount in words) ${amountInWords(o.total)}</td><td class="num">${num(o.total)}</td></tr></tfoot></table>
      <p class="f-small">In case of failure to make the full delivery within the time specified above, a penalty of one-tenth (1/10) of one percent for every day of delay shall be imposed on the undelivered item/s.</p>
      <div class="f-signs">${signBox('Conforme:', { name: '', title: 'Signature over printed name of supplier / date' })}${signBox('Very truly yours:', o.approvedBy || sig('head'))}</div>
      <table class="f-table f-kv"><tbody><tr><th>Fund cluster</th><td>${o.fund}</td><th>ORS/BURS no.</th><td>${o.ors?.no || ''}</td><th>Amount</th><td>${num(o.total)}</td></tr></tbody></table>
      <div class="f-signs">${signBox('', sig('accountant'), html`<span class="f-cap">Signature over printed name of Chief Accountant / Head of Accounting Division/Unit</span>`)}</div>`;
  },
  async iar(id) {
    const i = await api.get(`/api/finance/iars/${id}`);
    const o = await api.get(`/api/finance/pos/${i.poId}`);
    return html`${head('Inspection and Acceptance Report', APPENDIX.iar, { fund: i.fund, no: i.no, date: i.date })}${cancelledLine(i.cancelled)}
      <table class="f-table f-kv"><tbody><tr><th>Supplier</th><td>${i.supplierName}</td><th>Invoice no.</th><td>${i.invoiceNo} · ${fmtDate(i.invoiceDate)}</td></tr><tr><th>PO no./date</th><td>${o.no} · ${fmtDate(o.date)}</td><th>Requisitioning office</th><td>${o.office}</td></tr></tbody></table>
      <table class="f-table"><thead><tr><th>Stock/property no.</th><th>Description</th><th>Unit</th><th class="num">Quantity</th><th class="num">Amount</th></tr></thead>
      <tbody>${i.lines.map((l) => html`<tr><td>${o.items[l.line].stockNo || ''}</td><td>${o.items[l.line].description}</td><td>${o.items[l.line].unit}</td><td class="num">${l.qty}</td><td class="num">${num(l.amount)}</td></tr>`)}</tbody>
      <tfoot><tr><td colspan="4">Total</td><td class="num">${num(i.total)}</td></tr></tfoot></table>
      ${i.daysLate ? html`<p class="f-small">Delivered ${i.daysLate} day${i.daysLate === 1 ? '' : 's'} after the delivery term: liquidated damages ₱${num(i.liquidatedDamages)}.</p>` : ''}
      <div class="f-signs"><div class="f-box"><strong>Inspection</strong><br />Date inspected: ${fmtDate(i.inspectedDate)}<br />☒ Inspected, verified and found in order as to quantity and specifications${signBox('', { name: i.inspectedBy, title: 'Inspection Officer / Inspection Committee' })}</div>
        <div class="f-box"><strong>Acceptance</strong><br />Date received: ${fmtDate(i.date)}<br />☒ ${(i.complete ?? o.items.every((x) => x.delivered >= x.qty)) ? 'Complete' : 'Partial (pls. specify quantity)'}${signBox('', { name: i.acceptedBy, title: sig('supply').title })}</div></div>`;
  },
  async ris(id) {
    const r = await api.get(`/api/finance/ris/${id}`);
    return html`${head('Requisition and Issue Slip', APPENDIX.ris, { no: r.no, date: r.date, extra: html`<span>Division/office: <strong>${r.officeName}</strong></span>` })}
      <table class="f-table"><thead><tr><th colspan="4">Requisition</th><th colspan="2">Stock available?</th><th colspan="2">Issue</th></tr><tr><th>Stock no.</th><th>Unit</th><th>Description</th><th class="num">Quantity</th><th>Yes</th><th>No</th><th class="num">Quantity</th><th>Remarks</th></tr></thead>
      <tbody>${r.items.map((i) => html`<tr><td>${i.stockNo}</td><td>${i.unit}</td><td>${i.description}</td><td class="num">${i.qty}</td><td>${i.onHand >= i.qty ? '✓' : ''}</td><td>${i.onHand < i.qty ? '✓' : ''}</td><td class="num">${r.status === 'issued' ? i.issued : ''}</td><td></td></tr>`)}</tbody></table>
      <p><strong>Purpose:</strong> ${r.purpose}</p>
      <div class="f-signs four">${signBox('Requested by:', { name: r.requestedBy.name })}${signBox('Approved by:', { name: r.approvedBy || '' })}${signBox('Issued by:', { name: r.issuedBy || '', title: sig('supply').title })}${signBox('Received by:', { name: r.receivedBy || '' })}</div>`;
  },
  async par(id) {
    const p = await api.get(`/api/finance/property/${id}`);
    const ppe = p.type === 'ppe';
    const issued = [...p.history].reverse().find((h) => h.docNo === p.docNo);
    return html`${head(ppe ? 'Property Acknowledgment Receipt' : 'Inventory Custodian Slip', ppe ? APPENDIX.par : APPENDIX.ics, { fund: p.fund, no: p.docNo, date: issued?.date })}
      <table class="f-table"><thead><tr><th class="num">Quantity</th><th>Unit</th>${ppe ? '' : html`<th class="num">Unit cost</th><th class="num">Total cost</th>`}<th>Description</th><th>${ppe ? 'Property number' : 'Inventory item no.'}</th>${ppe ? html`<th>Date acquired</th><th class="num">Amount</th>` : html`<th>Estimated useful life</th>`}</tr></thead>
      <tbody><tr><td class="num">1</td><td>unit</td>${ppe ? '' : html`<td class="num">${num(p.cost)}</td><td class="num">${num(p.cost)}</td>`}<td>${p.description}${p.serialNo ? html`<br /><small>Serial no. ${p.serialNo}</small>` : ''}</td><td>${p.propertyNo}</td>${ppe ? html`<td class="nowrap">${fmtDate(p.acquired)}</td><td class="num">${num(p.cost)}</td>` : html`<td>${p.life ? `${p.life} years` : ''}</td>`}</tr></tbody></table>
      <div class="f-signs">${signBox('Received by:', { name: p.custodianName, title: 'Signature over printed name of end user' })}${signBox(ppe ? 'Issued by:' : 'Received from:', sig('supply'))}</div>`;
  },
  async ics(id) {
    return FORMS.par(id);
  },
  async iirusp(id) {
    const r = await api.get(`/api/finance/iirusps/${id}`);
    const live = r.items.filter((i) => i.status !== 'withdrawn');
    const mark = (i, c) => (i.column === c ? (c === 'other' ? i.modeLabel : '1') : '');
    const ord = (n) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
    const day = (d) => (d ? `${ord(Number(d.slice(8, 10)))} day of ${new Date(`${d}T00:00:00`).toLocaleDateString('en-PH', { month: 'long', year: 'numeric' })}` : '____ day of ______________');
    const status = { reported: 'Waiting for approval: not yet approved', 'not-approved': `Not approved: ${r.decision?.reason || ''}`, withdrawn: 'Withdrawn' }[r.status];
    return html`<div class="f-landscape">
      <div class="f-appendix">Annex ${SEMI_ANNEX.iirusp}</div>
      <header class="f-head"><h2>Inventory and Inspection Report of Unserviceable Semi-expendable Property</h2><div>As at ${long(r.inspectedOn || r.date)}</div>
        <div class="f-entity"><span>Entity name: <strong>${fin.settings.entity.name}</strong></span><span>Fund cluster: <strong>${r.fund} · ${fundName(r.fund)}</strong></span></div>
        <div class="f-meta"><span>IIRUSP no.: <strong>${r.no}</strong></span><span>Date: <strong>${long(r.date)}</strong></span></div></header>
      ${status ? html`<p class="f-status">${status}</p>` : ''}
      <table class="f-table"><tbody><tr><td class="center"><strong>${r.officer.name}</strong><br /><span class="f-small">(Name of accountable officer)</span></td><td class="center"><strong>${r.officer.title}</strong><br /><span class="f-small">(Designation)</span></td><td class="center"><strong>${r.officer.station}</strong><br /><span class="f-small">(Station)</span></td></tr></tbody></table>
      <div class="table-scroll"><table class="f-table f-wide"><thead>
        <tr><th colspan="10" class="center">Inventory</th><th colspan="6" class="center">Inspection and disposal</th><th colspan="2" class="center">Record of sales</th></tr>
        <tr><th>Date acquired</th><th class="f-desc">Particulars / articles</th><th>Semi-expendable property no.</th><th class="num">Qty</th><th>Unit</th><th class="num">Unit cost</th><th class="num">Total cost</th><th class="num">Accum. impairment losses</th><th class="num">Carrying amount</th><th>Remarks</th>
          <th class="center">Sale</th><th class="center">Transfer</th><th class="center">Destruction</th><th>Others (specify)</th><th class="num">Total</th><th class="num">Appraised value</th><th>O.R. no.</th><th class="num">Amount</th></tr></thead>
      <tbody>${live.map((i) => html`<tr><td class="nowrap">${fmtDate(i.acquired)}</td><td class="f-desc">${i.description}</td><td>${i.propertyNo}</td><td class="num">${i.qty}</td><td>${i.unit}</td><td class="num">${num(i.cost)}</td><td class="num">${num(i.cost * i.qty)}</td><td class="num"></td><td class="num">${num(i.carrying || 0)}</td><td>${i.remarks || ''}</td>
        <td class="center">${mark(i, 'sale')}</td><td class="center">${mark(i, 'transfer')}</td><td class="center">${mark(i, 'destruction')}</td><td>${mark(i, 'other')}</td><td class="num">${i.qty}</td><td class="num">${i.appraised ? num(i.appraised) : ''}</td><td>${i.orNo || ''}</td><td class="num">${i.saleAmount ? num(i.saleAmount) : ''}</td></tr>`)}</tbody>
      <tfoot><tr><td colspan="3">Total</td><td class="num">${live.length}</td><td></td><td></td><td class="num">${num(r.totalCost)}</td><td></td><td class="num">${num(r.totalCarrying)}</td><td colspan="5"></td><td class="num">${live.length}</td><td class="num">${num(r.totalAppraised)}</td><td></td><td class="num">${r.totalSales ? num(r.totalSales) : ''}</td></tr></tfoot></table></div>
      <p class="f-small">Semi-expendable property is expensed when issued, so an item already issued has no carrying amount in the books.${r.reason ? ` Remarks: ${r.reason}` : ''}</p>
      <div class="f-signs three">
        <div class="f-box">I HEREBY request inspection and disposition, pursuant to Section 79 of PD 1445, of the property enumerated above.${signBox('Requested by:', { name: r.officer.name, title: 'Signature over printed name of accountable officer' })}${signBox('Approved by:', r.status === 'approved' ? { name: r.decision.by, title: `Signature over printed name of authorized official · ${fmtDate(r.decision.date)}` } : { name: '', title: 'Signature over printed name of authorized official' })}</div>
        <div class="f-box">I CERTIFY that I have inspected each and every article enumerated in this report, and that the disposition made thereof was, in my judgment, the best for the public interest.${signBox('', { name: r.inspectedBy, title: `Signature over printed name of inspection officer · ${fmtDate(r.inspectedOn)}` })}</div>
        <div class="f-box">I CERTIFY that I have witnessed the disposition of the articles enumerated on this report this ${day(r.disposition?.date)}.${signBox('', { name: r.disposition?.witness || '', title: 'Signature over printed name of witness' })}</div>
      </div></div>`;
  },
  async or(id) {
    const r = await api.get(`/api/finance/receipts/${id}`);
    return html`<div class="f-or">
      <header><span>Accountable Form No. ${r.form || '51'}</span><strong>OFFICIAL RECEIPT</strong><span>of the Republic of the Philippines</span></header>
      <div class="f-or-no">No. <strong>${r.no}</strong>${r.status === 'cancelled' ? html` <span class="badge red">CANCELLED</span>` : ''}</div>
      <table class="f-table f-kv"><tbody><tr><th>Date</th><td>${long(r.date)}</td></tr><tr><th>Agency</th><td>${r.entity.name}</td></tr><tr><th>Fund</th><td>${r.fund}</td></tr><tr><th>Payor</th><td>${r.payorName}</td></tr></tbody></table>
      <table class="f-table"><thead><tr><th>Nature of collection</th><th>Account code</th><th class="num">Amount</th></tr></thead>
      <tbody>${r.lines.map((l) => html`<tr><td>${l.description}</td><td>${l.code}</td><td class="num">${num(l.amount)}</td></tr>`)}</tbody>
      <tfoot><tr><td colspan="2">Total</td><td class="num">${num(r.total)}</td></tr></tfoot></table>
      <p class="f-small">Amount in words: <em>${amountInWords(r.total)}</em></p>
      <p class="f-small">${r.mode === 'cash' ? '☒' : '☐'} Cash &nbsp; ${r.mode === 'check' ? '☒' : '☐'} Check ${r.checkNo ? `no. ${r.checkNo} ${r.bank}` : ''} &nbsp; ${r.mode === 'online' ? '☒' : '☐'} Online</p>
      <p class="f-small">Received the amount stated above.</p>
      ${signBox('', { name: r.collectorName, title: 'Collecting Officer' })}
    </div>`;
  },
  async rcd(id) {
    const c = await api.get(`/api/finance/rcds/${id}`);
    return html`${head('Report of Collections and Deposits', APPENDIX.rcd, { fund: c.fund, no: c.no, date: c.date, extra: html`<span>Collecting officer: <strong>${c.collectorName}</strong></span>` })}${cancelledLine(c.cancelled)}
      <h3 class="f-sub">A. Collections</h3>
      <table class="f-table"><thead><tr><th>Date</th><th>O.R. no.</th><th>Payor</th><th>Nature of collection</th><th class="num">Amount</th></tr></thead>
      <tbody>${c.receipts.map((r) => html`<tr><td class="nowrap">${fmtDate(r.date)}</td><td>${r.no}</td><td>${r.status === 'cancelled' ? 'CANCELLED' : r.payorName}</td><td>${r.lines.map((l) => l.description).join(', ')}</td><td class="num">${r.status === 'cancelled' ? '' : num(r.total)}</td></tr>`)}</tbody>
      <tfoot><tr><td colspan="4">Total</td><td class="num">${num(c.total)}</td></tr></tfoot></table>
      <h3 class="f-sub">B. Remittances/Deposits</h3>
      <table class="f-table"><thead><tr><th>Bank / account</th><th>Reference (deposit slip)</th><th>Date</th><th class="num">Amount</th></tr></thead>
      <tbody><tr><td>${c.bank ? `${c.bank.name} ${c.bank.number}` : ''}</td><td>${c.deposit?.slipNo || ''}</td><td class="nowrap">${fmtDate(c.deposit?.date)}</td><td class="num">${c.deposit ? num(c.total) : ''}</td></tr></tbody></table>
      <h3 class="f-sub">C. Accountability for accountable forms</h3><p class="f-small">Official receipts no. ${c.from} to ${c.to} issued (${c.count} with collections).</p>
      <div class="f-signs"><div class="f-box">Certification: I hereby certify that this Report of Collections and Deposits, including supporting documents, is true and correct.${signBox('', { name: c.collectorName, title: 'Collecting Officer' })}</div>
        <div class="f-box">Verification and acknowledgment: I hereby certify that the foregoing report of collections has been verified and acknowledge receipt of ₱${num(c.total)}.${signBox('', sig('cashier'))}</div></div>`;
  },
  async lddap(id) {
    const l = await api.get(`/api/finance/lddaps/${id}`);
    return html`${head('List of Due and Demandable Accounts Payable – Advice to Debit Account', APPENDIX.lddap, { fund: l.fund, no: l.no, date: l.date, extra: html`<span>MDS-GSB branch/account: <strong>${l.bank ? `${l.bank.name} ${l.bank.number}` : ''}</strong></span>` })}
      <table class="f-table"><thead><tr><th>Creditor</th><th>Preferred servicing bank / account no.</th><th>ORS/BURS no.</th><th>UACS / allotment class</th><th class="num">Gross amount</th><th class="num">Withholding tax and deductions</th><th class="num">Net amount</th><th>Remarks</th></tr></thead>
      <tbody>${l.dvs.map((d) => html`<tr><td>${d.payee.name}</td><td>${d.payee.bankName || ''} ${d.payee.bankAccount || ''}</td><td>${d.ors?.no || ''}</td><td>${d.objectCodes}</td><td class="num">${num(d.gross)}</td><td class="num">${num(d.gross - d.net)}</td><td class="num">${num(d.net)}</td><td>DV ${d.no}</td></tr>`)}</tbody>
      <tfoot><tr><td colspan="6">Total</td><td class="num">${num(l.total)}</td><td></td></tr></tfoot></table>
      <p class="f-small">Total amount in words: <em>${amountInWords(l.total)}</em></p>
      <p class="f-small">I hereby warrant that the above list of due and demandable accounts payable is in accordance with existing budgeting, accounting and auditing rules and regulations.</p>
      <div class="f-signs">${signBox('Certified correct:', sig('accountant'))}${signBox('Approved:', sig('head'))}</div>`;
  },
  // A cash report (Finance → Cash reports): a certified version exactly as signed, or today's draft.
  async cashrep(id, query) {
    const doc = id === 'draft'
      ? (await api.get(`/api/finance/cash-reports/${encodeURIComponent(query.tab || 'rci')}?${new URLSearchParams(Object.entries(query).filter(([k]) => k !== 'tab'))}`)).doc
      : (await api.get(`/api/finance/cash-report-versions/${id}`)).doc;
    const DATE = /^\d{4}-\d{2}-\d{2}$/;
    const show = (v, c) => (c?.money && typeof v === 'number' ? num(v) : typeof v === 'string' && DATE.test(v) ? fmtDate(v) : v ?? '');
    const pairs = doc.header.filter(([k]) => k !== 'Entity name');
    const signs = doc.certs.filter((c) => c.role !== 'bank');
    const bank = doc.certs.filter((c) => c.role === 'bank');
    // A report with many columns (FAR No. 4) prints on A4 landscape.
    return html`<div class="${doc.tables.some((t) => t.columns.length > 7) ? 'f-landscape' : ''}"><div class="f-appendix">${doc.appendix || ''}</div>
      <header class="f-head"><h2>${doc.title}</h2><div class="f-entity"><span>Entity name: <strong>${doc.header.find(([k]) => k === 'Entity name')?.[1] || fin.settings.entity.name}</strong></span></div></header>
      ${id === 'draft' ? html`<p class="f-draft">Draft – not certified</p>` : doc.status ? html`<p class="f-small">${doc.status}</p>` : ''}
      <table class="f-table f-kv"><tbody>${Array.from({ length: Math.ceil(pairs.length / 2) }, (_, i) => pairs.slice(i * 2, i * 2 + 2)).map((row) => html`<tr>${row.map(([k, v]) => html`<th>${k}</th><td>${typeof v === 'number' ? num(v) : v}</td>`)}${row.length < 2 ? html`<th></th><td></td>` : ''}</tr>`)}</tbody></table>
      ${doc.tables.map((t) => html`${t.title ? html`<h3 class="f-sub">${t.title}</h3>` : ''}
        <div class="f-scroll"><table class="f-table"><thead><tr>${t.columns.map((c) => html`<th class="${c.money ? 'num' : ''}">${c.label}</th>`)}</tr></thead>
        <tbody>${t.rows.length ? t.rows.map((r) => html`<tr class="${r.cancelled ? 'cancelled' : ''}">${r.cells.map((v, i) => html`<td class="${t.columns[i]?.money ? 'num' : ''}">${show(v, t.columns[i])}</td>`)}</tr>`) : html`<tr><td colspan="${t.columns.length}"><em>None.</em></td></tr>`}</tbody>
        ${t.foot?.length ? html`<tfoot>${t.foot.map((r) => html`<tr>${r.cells.map((v, i) => html`<td class="${t.columns[i]?.money ? 'num' : ''}">${show(v, t.columns[i])}</td>`)}</tr>`)}</tfoot>` : ''}</table></div>`)}
      ${(doc.notes || []).map((n) => html`<p class="f-small">${n}</p>`)}
      ${signs.filter((c) => c.text).map((c) => html`<p class="f-small">${c.text}</p>`)}
      <div class="f-signs">${signs.map((c) => signBox(c.label, { name: c.name, title: c.title }))}</div>
      ${bank.length ? html`<div class="f-box"><strong>For the MDS-GSB's use</strong><div class="f-signs four">${bank.map((c) => signBox(c.label.replace(' (MDS-GSB)', ''), { name: '', title: c.title }))}</div></div>` : ''}
      <p class="f-small">Printed ${fmtDate(new Date().toISOString().slice(0, 10))} from ATLAS Finance.</p></div>`;
  },
  async 2307(id, query) {
    const d = await api.get(`/api/finance/taxes/2307?${new URLSearchParams({ payeeId: id, year: query.year, quarter: query.quarter, kind: query.kind || 'ewt' })}`);
    return html`<div class="f-appendix">BIR Form No. 2307</div>
      <header class="f-head"><h2>Certificate of Creditable Tax Withheld at Source</h2><div class="f-meta"><span>For the period from <strong>${long(d.from)}</strong> to <strong>${long(d.to)}</strong></span></div></header>
      <h3 class="f-sub">Part I – Payee information</h3><table class="f-table f-kv"><tbody><tr><th>TIN</th><td>${d.payee.tin || ''}</td></tr><tr><th>Payee's name</th><td>${d.payee.name}</td></tr><tr><th>Registered address</th><td>${d.payee.address || ''}</td></tr></tbody></table>
      <h3 class="f-sub">Part II – Payor information</h3><table class="f-table f-kv"><tbody><tr><th>TIN</th><td>${d.payor.tin || ''}</td></tr><tr><th>Payor's name</th><td>${d.payor.name}</td></tr><tr><th>Registered address</th><td>${d.payor.address || ''}</td></tr></tbody></table>
      <h3 class="f-sub">Part III – Details of monthly income payments and taxes withheld${d.kind === 'vat' ? ' (business taxes: VAT and percentage tax withheld)' : ''}</h3>
      <table class="f-table f-2307"><thead><tr><th>Income payments subject to ${d.kind === 'vat' ? 'withholding of business tax' : 'expanded withholding tax'}</th><th>ATC</th><th class="num">1st month of the quarter</th><th class="num">2nd month</th><th class="num">3rd month</th><th class="num">Total</th><th class="num">Tax withheld for the quarter</th></tr></thead>
      <tbody>${d.rows.map((r) => html`<tr><td>${r.label}</td><td>${r.atc}</td>${r.months.map((m) => html`<td class="num">${m ? num(m) : ''}</td>`)}<td class="num">${num(r.total)}</td><td class="num">${num(r.tax)}</td></tr>`)}</tbody>
      <tfoot><tr><td colspan="5">Total</td><td class="num">${num(d.total)}</td><td class="num">${num(d.tax)}</td></tr></tfoot></table>
      <p class="f-small">We declare under the penalties of perjury that this certificate has been made in good faith, verified by us, and to the best of our knowledge and belief, is true and correct, pursuant to the provisions of the National Internal Revenue Code, as amended, and the regulations issued under authority thereof.</p>
      <div class="f-signs">${signBox('Payor / authorized representative / tax agent:', d.signatory)}${signBox('Conforme: payee / authorized representative:', { name: d.payee.name, title: 'Signature over printed name' })}</div>`;
  },
};

export async function printView(el, params, query) {
  const make = FORMS[params.kind];
  if (!make) throw new Error('Unknown form.');
  const body = await make(params.id, query);
  const slip = params.kind === 'dv' ? await routingSlip('dv', params.id) : ''; // the routing slip under the voucher (views/routing.js)
  const back = RFQ_BACK[params.kind]?.(params.id) || { jev: ['/journals', 'Journal entries'], ors: [`/obligations/${params.id}`, 'Obligation'], dv: [`/dvs/${params.id}`, 'Voucher'], pr: [`/prs/${params.id}`, 'Purchase request'], po: [`/pos/${params.id}`, 'Purchase order'], iar: ['/pos', 'Purchase orders'], ris: [`/ris/${params.id}`, 'Requisition'], par: [`/property/${params.id}`, 'Property'], ics: [`/property/${params.id}`, 'Property'], iirusp: [`/iirusps/${params.id}`, 'IIRUSP'], or: [isStaff() ? '/receipts' : '/me', isStaff() ? 'Official receipts' : 'My payments'], rcd: [`/rcds/${params.id}`, 'Report'], lddap: ['/lddap', 'LDDAP-ADA'], 2307: ['/taxes?tab=alpha', 'Taxes'], cashrep: ['/cash-reports', 'Cash reports'] }[params.kind];
  mount(el, html`
    <div class="no-print">${pageHead('Print', 'Prints on A4. Sign the printed copy where marked.', html`<button class="btn primary" id="print">${icon('file', 16)} Print</button>`, back)}</div>
    <article class="document gov-form ${params.kind === 'or' ? 'small-form' : ''}">${body}${slip}</article>`);
  el.querySelector('#print').addEventListener('click', () => window.print());
}

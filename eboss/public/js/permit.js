// The permit as a printed page, used by the portal and the staff workspace.
import { html, raw, date, stamp } from './ui.js';
import qrcode from './vendor/qrcode.js';

export function permitPaper(p, lgu) {
  const url = `${location.origin}/verify/${p.no}`;
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  const closure = p.kind === 'closure';
  return html`<article class="paper">
    <div class="weave" aria-hidden="true"></div>
    <header><p>Republic of the Philippines<br>${lgu.region}<br>Province of ${lgu.province}</p><h2>${lgu.name}</h2><p>Office of the Municipal Mayor</p></header>
    <h1>${closure ? 'Certificate of Closure' : 'Business Permit'}</h1>
    <p class="paper-no">${p.no}</p>
    <p class="lead">${closure ? 'This certifies that the business below has closed and is retired from the municipal register.' : 'Permission is granted to operate the business below, subject to law and to municipal ordinances.'}</p>
    <h3>${p.name}</h3>
    <dl><div><dt>Owner</dt><dd>${p.ownerName}</dd></div><div><dt>Address</dt><dd>${p.address}, Barangay ${p.barangay}, ${lgu.shortName}</dd></div><div><dt>Line of business</dt><dd>${p.lines}</dd></div><div><dt>Business number</dt><dd>${p.businessNo}</dd></div><div><dt>Issued</dt><dd>${date(p.issuedAt)}</dd></div>${p.validUntil && html`<div><dt>Valid until</dt><dd>${date(p.validUntil)}</dd></div>`}</dl>
    <footer><div class="qr">${raw(qr.createSvgTag({ cellSize: 3, margin: 0, scalable: true }))}<span>Scan to check this ${closure ? 'certificate' : 'permit'}</span></div>
      <div class="sign"><b>${p.signature.name}</b><span>${p.signature.role}</span><small>Signed in the system ${stamp(p.signature.at)}<br>Code ${p.signature.code}</small></div></footer>
    ${p.status !== 'active' && p.status !== 'closed' ? html`<div class="stamp">${p.status}</div>` : ''}
    <div class="stamp sample">Sample only</div>
  </article>`;
}

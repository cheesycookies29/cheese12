// ATLAS Finance – document routing and attachments (FMIS PL-55, PL-117).
//
// Routing log (PL-55). The paper still moves between offices; ATLAS records it. On a PR, PO, IAR,
// ORS/BURS, DV or liquidation report:
//  - Received: the office that now holds the document says so. The office, the person signed in,
//    and the server's date and time are recorded, with remarks. Only that office's people can (the
//    routing office's permission, shared/finance-routing.js); never the person who sent it.
//  - Forwarded to: the office holding it sends it on (the receiving office then says Received).
//  - Filed: the end of its route.
//  Entries are never changed or removed (db.data.finRouting); a correction is a new entry. The
//  tracking report shows where each document is now, how long it was with each office, and the
//  documents with one office longer than the setting (Finance settings → Routing & attachments).
//
// Attachments (PL-117). Files on those documents (PDFs, pictures, office documents, at most the
// Finance settings' size), checked from their bytes (server/dms/types.js: programs, macros, scripts,
// web pages refused whatever their name) and kept encrypted at rest in data/finance-files with ATLAS
// Documents' store (server/dms/blobs.js, a key of its own); only their details are in db.json
// (db.data.finAttachments). They stay on the document and are seen at every later step: a voucher
// shows its ORS's, PO's, PR's and IAR's files, read-only. Only someone who can see the document
// downloads one (checked on every download; each download is in the audit log, and holds a place
// among the downloads running at once, server/download-gate.js). A file is removed only by the
// person who added it while the document is a draft; after that it can only be marked superseded,
// with a reason, and stays. Once the voucher is certified (Box C), a file added to it needs a note.
//
// Required attachments (Box C). Each transaction type has a list (ATLAS's default list based on COA
// Circular 2012-001; the Chief Accountant confirms and changes it). At Box C the list shows each
// requirement met (a file, or the record in ATLAS: the RFQ and the awarded abstract a PO was made from
// count) or missing; certifying with one missing asks the accountant for the reason, which is kept
// on the voucher. It does not block (the signed paper may still be the official copy), but the
// voucher then prints the supporting documents as lacking, never as complete.
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { HttpError, text } from './util.js';
import { t } from './validate.js';
import { userCan } from '../shared/roles.js';
import { decidersFor, EMPLOYEE_ROLES } from './notifications.js';
import { createBlobStore, BlobError } from './dms/blobs.js';
import { checkFile, contentDisposition } from './dms/types.js';
import { PR_STATUS, PO_STATUS, ORS_STATUS, DV_STATUS } from '../shared/finance.js';
import {
  DOC_KINDS, DOC_KIND_IDS, ROUTING_PERMISSIONS, TRANSACTION_TYPES, TRANSACTION_TYPE_IDS, RECORDS, DEFAULT_CHECKLISTS, ATTACH_FAMILIES,
  MAX_ATTACH_MB, mergeRouting, typeLabel, heldFor,
} from '../shared/finance-routing.js';

const MB = 1024 * 1024;
const NOT_FOUND = 'That document is not there, or you do not have access to it.';
// Finance permissions that do work on documents (a view-only account can look and download, not add).
const WRITE_PERMISSIONS = ['finance.budget', 'finance.procure', 'finance.disburse', 'finance.accounts', 'finance.inventory', 'finance.property', 'finance.approve', 'finance.collect'];
const INLINE_EXTS = new Set(['pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp']);
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// The engine's messages name CORE and its Document control; here they name ATLAS and this screen.
const atlas = (s) => String(s).replace(/\bCORE\b/g, 'ATLAS').replace(/ An administrator can allow them in Document control\./, ' Attach a PDF, a picture or an office document.');

export function registerRoutingRoutes(route, fx, { dir = null } = {}) {
  const { data, save, fail } = fx;
  const D = () => data();
  const ctx = fx.ctx;
  const db = ctx.db;
  const filesDir = dir || ctx.financeFilesDir || (db.dir ? path.join(db.dir, 'finance-files') : path.join(os.tmpdir(), `atlas-finance-files-${randomUUID()}`));
  const blobs = createBlobStore(filesDir, ctx.secrets.derive('finance.attachments'));
  // While the tracking report is worked out (one synchronous pass), the settings and the offices are
  // read once (`scope`); everywhere else, each time.
  let scope = null;
  const R = () => scope?.R || mergeRouting(fx.S().routing);
  const now = () => ctx.now();
  const stamp = () => now().toISOString();
  const atts = () => (Array.isArray(D().finAttachments) ? D().finAttachments : (D().finAttachments = []));
  const routing = () => (Array.isArray(D().finRouting) ? D().finRouting : (D().finRouting = []));
  const byId = (list, id) => (id ? fx.byId(list || [], id) || null : null); // indexed while a page is read

  // ----- The documents -----
  const KINDS = {
    pr: { coll: 'finPrs', name: (d) => `PR ${d.no}`, what: (d) => d.purpose, link: (d) => `/prs/${d.id}`, draft: (d) => d.status === 'draft', closed: (d) => d.status === 'cancelled', status: (d) => PR_STATUS[d.status] || d.status, office: (d) => d.office },
    po: { coll: 'finPos', name: (d) => `PO ${d.no}`, what: (d) => fx.cardName(d.supplierId), link: (d) => `/pos/${d.id}`, draft: (d) => d.status === 'draft', closed: (d) => d.status === 'cancelled', status: (d) => PO_STATUS[d.status] || d.status, office: (d) => d.office },
    iar: { coll: 'finIars', name: (d) => `IAR ${d.no}`, what: (d) => `${fx.cardName(d.supplierId)}${d.invoiceNo ? `, invoice ${d.invoiceNo}` : ''}`, link: (d) => `/folder/iar/${d.id}`, draft: () => false, closed: (d) => Boolean(d.cancelled), status: (d) => (d.cancelled ? 'Cancelled' : 'Accepted'), office: (d) => d.office },
    ors: { coll: 'finObligations', name: (d) => `${d.form || 'ORS'} ${d.no || '(draft)'}`, what: (d) => d.particulars, link: (d) => `/obligations/${d.id}`, draft: (d) => d.status === 'draft' && !d.submitted, closed: (d) => d.status === 'cancelled', status: (d) => (d.status === 'draft' && d.submitted ? 'Submitted' : ORS_STATUS[d.status] || d.status), office: (d) => d.office },
    dv: { coll: 'finDvs', name: (d) => `DV ${d.no || '(not yet numbered)'}`, what: (d) => `${fx.cardName(d.payeeId)}: ${d.particulars}`, link: (d) => `/dvs/${d.id}`, draft: (d) => d.status === 'draft' && !d.submitted, closed: (d) => d.status === 'cancelled', status: (d) => (d.status === 'draft' && d.submitted ? 'For certification (Box C)' : DV_STATUS[d.status] || d.status), office: (d) => d.office },
    liq: { coll: 'finLiquidations', name: (d) => `Liquidation ${d.no}`, what: (d) => `${fx.cardName(byId(D().finDvs, d.dvId)?.payeeId)}: advance DV ${byId(D().finDvs, d.dvId)?.no || ''}`, link: (d) => `/folder/liq/${d.id}`, draft: () => false, closed: (d) => Boolean(d.cancelled), status: (d) => (d.cancelled ? 'Cancelled' : 'Posted'), office: (d) => byId(D().finDvs, d.dvId)?.office || '' },
  };
  const kindOf = (k) => (DOC_KIND_IDS.includes(k) ? KINDS[k] : fail(NOT_FOUND, 404));
  const docOf = (k, id) => byId(D()[kindOf(k).coll], id);
  const docName = (k, d) => KINDS[k].name(d);
  // Who sees a document: Finance's offices (finance.view) see them all; an employee sees their own
  // purchase request, and whoever prepared an ORS or voucher sees it.
  function canSee(user, k, d) {
    if (!user || !d) return false;
    if (userCan(user, 'finance.view')) return true;
    if (k === 'pr') return d.requestedBy?.userId === user.id;
    if (k === 'ors' || k === 'dv') return d.createdById === user.id;
    return false;
  }
  const mayAttach = (user, k, d) => canSee(user, k, d) && !KINDS[k].closed(d) && (WRITE_PERMISSIONS.some((p) => userCan(user, p)) || (k === 'pr' && d.requestedBy?.userId === user.id));
  function visible(user, k, id) {
    const d = docOf(k, id);
    if (!canSee(user, k, d)) fail(NOT_FOUND, 404);
    return d;
  }

  // Earlier documents (whose files a later one shows) and later ones.
  const parents = (k, d) => {
    if (k === 'po') return [['pr', d.prId]];
    if (k === 'ors') return d.source?.kind === 'po' ? [['po', d.source.id]] : [];
    if (k === 'iar') return [['po', d.poId]];
    if (k === 'dv') return [['ors', d.orsId], ['iar', d.iarId]];
    if (k === 'liq') return [['dv', d.dvId]];
    return [];
  };
  function ancestors(k, d) {
    const out = [];
    const seen = new Set([`${k}|${d.id}`]);
    const walk = (kk, dd) => {
      for (const [pk, pid] of parents(kk, dd)) {
        const key = `${pk}|${pid}`;
        if (!pid || seen.has(key)) continue;
        const pd = docOf(pk, pid);
        if (!pd) continue;
        seen.add(key);
        out.push({ kind: pk, doc: pd });
        walk(pk, pd);
      }
    };
    walk(k, d);
    return out;
  }
  function children(k, d) {
    const of = (kk, list) => list.map((x) => ({ kind: kk, doc: x }));
    if (k === 'pr') return of('po', D().finPos.filter((x) => x.prId === d.id));
    if (k === 'po') return [...of('ors', [docOf('ors', d.orsId)].filter(Boolean)), ...of('iar', D().finIars.filter((x) => x.poId === d.id))];
    if (k === 'ors') return of('dv', D().finDvs.filter((x) => x.orsId === d.id));
    if (k === 'iar') return of('dv', D().finDvs.filter((x) => x.iarId === d.id));
    if (k === 'dv') return of('liq', D().finLiquidations.filter((x) => x.dvId === d.id));
    return [];
  }

  // ----- Offices -----
  // The routing offices, then Finance settings' responsibility centers not already named by one.
  function offices() {
    const own = R().offices.map((o) => ({ code: o.code, name: o.name, permission: o.permission || '', kind: 'routing' }));
    const codes = new Set(own.map((o) => o.code));
    const names = new Set(own.map((o) => o.name.toLowerCase()));
    return [...own, ...fx.S().offices.filter((o) => !codes.has(o.code) && !names.has(String(o.name).toLowerCase())).map((o) => ({ code: o.code, name: o.name, permission: '', kind: 'office' }))];
  }
  const officeOf = (code) => (scope ? scope.offices.get(code) : offices().find((o) => o.code === code)) || null;
  const officeName = (code) => officeOf(code)?.name || code || '—';
  // A routing office's people have its permission; a requesting office is anyone (not a student or
  // parent) who can see the document (ATLAS has no list of who works in which office yet).
  const mayActFor = (user, o, k, d) => Boolean(o) && (o.permission ? userCan(user, o.permission) : canSee(user, k, d) && !['student', 'guardian'].includes(user.role));
  // Saying Received is narrower. For a routing office: its people (its permission). For a requesting office
  // (a responsibility center): whoever holds the permission named in Finance settings → Routing & attachments,
  // else the finance offices (finance.view); never just anyone who can see the document.
  const mayReceiveFor = (user, o) => Boolean(o) && userCan(user, o.permission || R().requestingPermission || 'finance.view');
  // And only where the document was sent: to the office it was forwarded to, or, as its first entry, to any.
  const receivableAt = (o, w) => !w || (w.state === 'transit' && w.office === o.code);

  // ----- The routing log -----
  const entriesOf = (k, id) => routing().filter((e) => e.kind === k && e.docId === id).sort((a, b) => a.at.localeCompare(b.at));
  const hoursBetween = (a, b) => Math.max(0, (Date.parse(b) - Date.parse(a)) / 3600000);
  function whereNow(entries) {
    const last = entries.at(-1);
    if (!last) return null;
    if (last.action === 'forwarded') return { state: 'transit', office: last.to, from: last.office, since: last.at, by: last.by };
    return { state: last.action === 'filed' ? 'filed' : 'with', office: last.office, since: last.at, by: last.by };
  }
  // How long each office had it: from its Received to the next step (sent on, filed, or received elsewhere).
  function stops(entries) {
    const out = [];
    entries.forEach((e, i) => {
      if (e.action !== 'received') return;
      const next = entries.slice(i + 1).find((x) => x.action !== 'received' || x.office !== e.office);
      const left = next?.at || null;
      out.push({ office: e.office, officeName: officeName(e.office), receivedAt: e.at, receivedBy: e.by, leftAt: left, hours: hoursBetween(e.at, left || stamp()), filed: next?.action === 'filed' });
    });
    return out;
  }
  const entryOut = (e) => ({ id: e.id, action: e.action, office: e.office, officeName: officeName(e.office), to: e.to || '', toName: e.to ? officeName(e.to) : '', at: e.at, by: e.by, remarks: e.remarks || '' });
  function status(k, d, entries = entriesOf(k, d.id)) {
    const w = whereNow(entries);
    if (!w) return null;
    const hours = hoursBetween(w.since, stamp());
    return { ...w, officeName: officeName(w.office), fromName: w.from ? officeName(w.from) : '', hours, held: heldFor(hours), overdue: w.state !== 'filed' && !KINDS[k].closed(d) && hours > R().overdueDays * 24 };
  }
  function addEntry(user, k, d, action, office, { to = '', remarks = '' } = {}) {
    const e = { id: randomUUID(), kind: k, docId: d.id, action, office, to, at: stamp(), by: user.name, byId: user.id, remarks: text(remarks, 300) };
    routing().push(e);
    return e;
  }

  // ----- Attachments -----
  const active = (a) => !a.superseded;
  const attsOf = (k, id) => atts().filter((a) => a.kind === k && a.docId === id).sort((a, b) => a.at.localeCompare(b.at));
  const attOut = (user, a, d) => ({
    id: a.id, label: a.label, reqId: a.reqId || '', name: a.name, ext: a.ext, size: a.size, at: a.at, by: a.by, note: a.note || '',
    superseded: a.superseded ? { at: a.superseded.at, by: a.superseded.by, reason: a.superseded.reason } : null,
    url: `/api/finance/attachments/${a.id}`, inline: INLINE_EXTS.has(a.ext),
    canRemove: Boolean(user && a.byId === user.id && KINDS[a.kind].draft(d)),
    canSupersede: Boolean(user && !a.superseded && !KINDS[a.kind].draft(d) && (a.byId === user.id || userCan(user, 'finance.accounts'))),
  });

  // ----- Required attachments (Box C) -----
  function txType(d) {
    if (d.kind === 'advance') return TRANSACTION_TYPE_IDS.includes(`ca-${d.advanceType}`) ? `ca-${d.advanceType}` : 'ca-opex';
    if ((D().payrollRuns || []).some((r) => r.finance?.dvId === d.id)) return 'payroll';
    if (['goods', 'services', 'contractor', 'rent'].includes(d.nature)) return d.nature;
    if (String(d.nature).startsWith('professional')) return 'professional';
    return 'other';
  }
  function checklist(d) {
    const type = txType(d);
    const chain = ancestors('dv', d);
    const rec = (kk) => chain.find((x) => x.kind === kk)?.doc || null;
    const po = rec('po');
    // The abstract a PO was made from (its award approved), and the RFQ it canvassed.
    const abstract = po?.abstractId ? (D().finAbstracts || []).find((a) => a.id === po.abstractId && a.status !== 'cancelled') || null : null;
    const rfqId = po?.rfqId || abstract?.rfqId;
    const rfq = rfqId ? (D().finRfqs || []).find((r) => r.id === rfqId && r.status !== 'cancelled') || null : null;
    const records = { ors: rec('ors'), pr: rec('pr'), po, iar: rec('iar'), rfq, abstract, payroll: (D().payrollRuns || []).find((r) => r.finance?.dvId === d.id) || null };
    const recordName = (k, r) => (k === 'payroll' ? 'Payroll in ATLAS People'
      : k === 'abstract' ? `Abstract of quotations ${r.no}${r.status === 'awarded' ? `, award approved ${r.awardDate || ''}`.trimEnd() : ''}`
        : k === 'rfq' ? `RFQ ${r.no}${r.quotes?.length ? `, ${r.quotes.length} quotation${r.quotes.length === 1 ? '' : 's'}` : ''}` : docName(k, r));
    const files = [{ kind: 'dv', doc: d }, ...chain].flatMap((x) => attsOf(x.kind, x.doc.id).filter(active).map((a) => ({ a, from: docName(x.kind, x.doc) })));
    const items = (R().checklists[type] || []).map((i) => {
      if (i.record && RECORDS[i.record]) {
        const r = records[i.record];
        const ref = r ? recordName(i.record, r) : '';
        // A record not in ATLAS (e.g. a purchase made before ATLAS) can still be met by a file.
        const f = r ? [] : files.filter(({ a }) => a.reqId === i.id || norm(a.label) === norm(i.label));
        return { id: i.id, label: i.label, required: Boolean(i.required), record: i.record, met: Boolean(r) || f.length > 0, ref, files: f.map(({ a, from }) => ({ id: a.id, name: a.name, from })) };
      }
      const f = files.filter(({ a }) => a.reqId === i.id || norm(a.label) === norm(i.label));
      return { id: i.id, label: i.label, required: Boolean(i.required), record: '', met: f.length > 0, ref: '', files: f.map(({ a, from }) => ({ id: a.id, name: a.name, from })) };
    });
    return { type, typeLabel: typeLabel(type), items, missing: items.filter((i) => i.required && !i.met).map((i) => i.label), askReason: R().checkAtBoxC };
  }
  // Box C (server/finance-cash.js calls this just before certifying).
  fx.routing = {
    atBoxC(d, body, user) {
      const c = checklist(d);
      const reason = text(body?.missingReason, 500);
      if (c.missing.length && R().checkAtBoxC && !reason) {
        fail(`Required attachments are missing: ${c.missing.join('; ')}. Attach them, or give the reason for certifying without them (for example, the signed originals are with the paper voucher).`);
      }
      // incomplete: the voucher prints the supporting documents as lacking, with this list.
      d.boxCCheck = { type: c.type, typeLabel: c.typeLabel, missing: c.missing, incomplete: c.missing.length > 0, reason: c.missing.length ? reason : '', at: stamp(), by: user.name };
      if (c.missing.length) fx.audit(user, `Box C with required attachments missing (${c.missing.join('; ')})${reason ? `. Reason: ${reason}` : ''}`, { kind: 'dv', ref: d.id });
    },
    checklist,
  };

  // Requirement names to pick from when adding a file: the voucher's own list first.
  function requirementOptions(k, d) {
    const seen = new Set();
    const out = [];
    // The RFQ and the abstract are also often on paper (a purchase made outside ATLAS's RFQ): a file can meet them.
    const add = (i) => {
      if ((i.record && !['rfq', 'abstract'].includes(i.record)) || seen.has(i.id)) return;
      seen.add(i.id);
      out.push({ id: i.id, label: i.label });
    };
    if (k === 'dv') for (const i of R().checklists[txType(d)] || []) add(i);
    for (const id of TRANSACTION_TYPE_IDS) for (const i of R().checklists[id] || []) add(i);
    return out;
  }

  // ----- The folder: one document's routing, files and related documents -----
  function folderOut(user, k, d) {
    const K = KINDS[k];
    const entries = entriesOf(k, d.id);
    const where = status(k, d, entries);
    const list = offices().map((o) => ({ code: o.code, name: o.name, kind: o.kind, mine: mayActFor(user, o, k, d), receive: mayReceiveFor(user, o) && receivableAt(o, where) }));
    const holder = where && where.state !== 'transit' ? where.office : null;
    const groupOf = ({ kind, doc }) => ({ kind, id: doc.id, name: docName(kind, doc), kindLabel: DOC_KINDS[kind].label, link: KINDS[kind].link(doc), status: KINDS[kind].status(doc), files: attsOf(kind, doc.id).map((a) => attOut(user, a, doc)) });
    const out = {
      kind: k, id: d.id, name: docName(k, d), kindLabel: DOC_KINDS[k].label, what: K.what(d), link: K.link(d), status: K.status(d), office: K.office(d) || '', officeName: officeName(K.office(d)),
      draft: K.draft(d), closed: K.closed(d),
      entries: entries.map(entryOut), where, stops: stops(entries), overdueDays: R().overdueDays, offices: list,
      // Received: by an office the person acts for, not the one holding it; Forward and File: by the holder's people.
      canReceive: !K.closed(d) && list.some((o) => o.receive && o.code !== holder),
      canForward: !K.closed(d) && (where ? (where.state === 'transit' ? mayActFor(user, officeOf(where.from), k, d) : mayActFor(user, officeOf(where.office), k, d)) : list.some((o) => o.mine)),
      canFile: !K.closed(d) && Boolean(where && where.state === 'with' && mayActFor(user, officeOf(where.office), k, d)),
      files: attsOf(k, d.id).map((a) => attOut(user, a, d)),
      earlier: ancestors(k, d).filter((x) => canSee(user, x.kind, x.doc)).map(groupOf),
      later: children(k, d).filter((x) => canSee(user, x.kind, x.doc)).map((x) => ({ kind: x.kind, id: x.doc.id, name: docName(x.kind, x.doc), link: KINDS[x.kind].link(x.doc), status: KINDS[x.kind].status(x.doc), files: attsOf(x.kind, x.doc.id).filter(active).length })),
      canAttach: mayAttach(user, k, d),
      noteNeeded: k === 'dv' && ['certified', 'approved', 'paid'].includes(d.status),
      requirements: requirementOptions(k, d),
      maxUploadMb: R().maxUploadMb,
    };
    if (k === 'dv' && userCan(user, 'finance.view')) {
      out.checklist = checklist(d);
      out.boxCCheck = d.boxCCheck || null;
    }
    return out;
  }
  route('GET', '/api/finance/folder/:kind/:id', 'finance', ({ user, params }) => folderOut(user, params.kind, visible(user, params.kind, params.id)));

  // ----- Received, forwarded, filed -----
  const tellOffice = (o, user, k, d) => {
    if (!o?.permission) return;
    const to = decidersFor(D(), o.permission, { exclude: [user.id], roles: EMPLOYEE_ROLES });
    fx.ctx.notify?.(to, { system: 'fmis', kind: 'routing.forwarded', title: `${user.name} sent ${docName(k, d)} to the ${o.name}`, body: 'Say Received when the papers reach your office', link: `/finance/#${KINDS[k].link(d)}` }, { actorId: user.id });
  };
  route('POST', '/api/finance/folder/:kind/:id/receive', 'finance', ({ user, params, body }) => {
    const k = params.kind;
    const d = visible(user, k, params.id);
    if (KINDS[k].closed(d)) fail(`${docName(k, d)} is cancelled.`);
    const o = officeOf(String(body.office || '')) || fail('Pick the office that received it.');
    if (!mayReceiveFor(user, o)) fail(o.permission ? `Only the ${o.name}'s people say it was received there.` : `Receipt at the ${o.name} is recorded by ${R().requestingPermission ? 'the office named for it in the routing settings' : 'the finance offices'}.`, 403);
    const w = whereNow(entriesOf(k, d.id));
    if (w?.state === 'with' && w.office === o.code) fail(`The ${o.name} already has it (received ${new Date(w.since).toLocaleString('en-PH')}).`);
    // Received only where it was sent (or anywhere, as the document's first entry).
    if (w && !receivableAt(o, w)) fail(w.state === 'transit' ? `It was sent to the ${officeName(w.office)}, not the ${o.name}: the ${officeName(w.office)} says Received.` : `It is ${w.state === 'filed' ? 'filed' : ''}${w.state === 'filed' ? ' at' : 'with'} the ${officeName(w.office)}: the ${officeName(w.office)} sends it to the ${o.name} first.`);
    // The receiving office records the receipt, never the person who sent it.
    if (w?.state === 'transit' && entriesOf(k, d.id).at(-1).byId === user.id) fail('You sent it: the receiving office says when it arrives.');
    const e = addEntry(user, k, d, 'received', o.code, { remarks: body.remarks });
    fx.audit(user, `Received ${docName(k, d)} at the ${o.name}${e.remarks ? `: ${e.remarks}` : ''}`, { kind: 'routing', ref: d.id });
    save();
    return folderOut(user, k, d);
  }, { body: { office: t.str(40), remarks: t.str(600) } });
  route('POST', '/api/finance/folder/:kind/:id/forward', 'finance', ({ user, params, body }) => {
    const k = params.kind;
    const d = visible(user, k, params.id);
    if (KINDS[k].closed(d)) fail(`${docName(k, d)} is cancelled.`);
    const w = whereNow(entriesOf(k, d.id));
    // From the office that holds it; on its way somewhere, the sender may send it elsewhere instead.
    const fromCode = w ? (w.state === 'transit' ? w.from : w.office) : String(body.from || '');
    const from = officeOf(fromCode) || fail('Pick the office it is sent from.');
    if (!mayActFor(user, from, k, d)) fail(`Only the ${from.name}'s people send it on${w?.state === 'transit' ? '' : ' (it is with them)'}.`, 403);
    const to = officeOf(String(body.to || '')) || fail('Pick the office it goes to.');
    if (to.code === from.code) fail(`It is with the ${from.name} already.`);
    if (w?.state === 'transit' && w.office === to.code) fail(`It is on its way to the ${to.name} already.`);
    const e = addEntry(user, k, d, 'forwarded', from.code, { to: to.code, remarks: body.remarks });
    fx.audit(user, `Sent ${docName(k, d)} from the ${from.name} to the ${to.name}${e.remarks ? `: ${e.remarks}` : ''}`, { kind: 'routing', ref: d.id });
    tellOffice(to, user, k, d);
    save();
    return folderOut(user, k, d);
  }, { body: { from: t.str(40), to: t.str(40), remarks: t.str(600) } });
  route('POST', '/api/finance/folder/:kind/:id/file', 'finance', ({ user, params, body }) => {
    const k = params.kind;
    const d = visible(user, k, params.id);
    const w = whereNow(entriesOf(k, d.id));
    if (w?.state !== 'with') fail(w?.state === 'filed' ? 'It is filed already.' : 'An office receives it first, then files it.');
    const o = officeOf(w.office);
    if (!mayActFor(user, o, k, d)) fail(`Only the ${officeName(w.office)}'s people file it.`, 403);
    const e = addEntry(user, k, d, 'filed', o.code, { remarks: body.remarks });
    fx.audit(user, `Filed ${docName(k, d)} at the ${o.name}${e.remarks ? `: ${e.remarks}` : ''}`, { kind: 'routing', ref: d.id });
    save();
    return folderOut(user, k, d);
  }, { body: { remarks: t.str(600) } });

  // ----- Attachments: add, download, remove (drafts), mark superseded -----
  const refused = (a, d, k, detail) => ctx.audit?.({ kind: 'document', system: 'finance', action: 'Attachment refused', actor: a.user, target: { id: d.id, name: docName(k, d) }, ip: a.ip, agent: a.agent, outcome: 'refused', detail: String(detail).slice(0, 400) });
  route('POST', '/api/finance/folder/:kind/:id/attachments', 'finance', (a) => {
    const { user, params, body } = a;
    const k = params.kind;
    const d = visible(user, k, params.id);
    if (!mayAttach(user, k, d)) fail(KINDS[k].closed(d) ? `${docName(k, d)} is cancelled: nothing more is added to it.` : 'Your account cannot add files to this document.', 403);
    const req = body.reqId ? requirementOptions(k, d).find((r) => r.id === body.reqId) : null;
    const label = text(body.label, 200) || req?.label || fail('Say what the file is (for example, Sales invoice).');
    const note = text(body.note, 300);
    if (k === 'dv' && ['certified', 'approved', 'paid'].includes(d.status) && !note) fail(`${docName(k, d)} is certified (Box C): say why this file is added now.`);
    const file = body.file;
    if (!file || typeof file.data !== 'string' || !file.name) fail('Choose a file.');
    const buf = Buffer.from(file.data.replace(/^data:[^,]*,/, ''), 'base64');
    if (!buf.length) fail('That file is empty.');
    const max = R().maxUploadMb;
    if (buf.length > max * MB) {
      refused(a, d, k, `${text(file.name, 200)}: ${Math.round(buf.length / MB)} MB, over ${max} MB`);
      fail(`Files can be at most ${max} MB. Scan it at a lower resolution, or split it.`);
    }
    const c = checkFile(buf, file.name, ATTACH_FAMILIES);
    if (!c.ok) {
      refused(a, d, k, `${text(file.name, 200)}: ${c.reason}`);
      fail(atlas(c.reason));
    }
    if (attsOf(k, d.id).length >= 60) fail('A document takes at most 60 files.');
    const stored = blobs.put(buf);
    try {
      if (attsOf(k, d.id).some((x) => active(x) && x.sha256 === stored.sha256)) fail(`This file is attached to ${docName(k, d)} already.`);
      const att = { id: randomUUID(), kind: k, docId: d.id, label, reqId: req?.id || '', name: c.name, ext: c.ext, family: c.family, mime: c.mime, size: stored.size, sha256: stored.sha256, blobId: stored.blobId, at: stamp(), by: user.name, byId: user.id, note, superseded: null };
      atts().push(att);
      fx.audit(user, `Attached ${label} (${c.name}) to ${docName(k, d)}${note ? `: ${note}` : ''}`, { kind: 'attachment', ref: d.id });
      save();
    } catch (err) {
      blobs.remove(stored.blobId); // nothing points to it (Finance puts its records back on a failure)
      throw err;
    }
    return folderOut(user, k, d);
  }, { body: { label: t.str(400), reqId: t.str(60), note: t.str(600), file: t.obj({ name: t.str(400), data: t.str(30 * MB) }) } });

  const attachment = (user, id) => {
    const att = atts().find((x) => x.id === id) || fail('That file is not there, or you do not have access to it.', 404);
    const d = docOf(att.kind, att.docId);
    if (!canSee(user, att.kind, d)) fail('That file is not there, or you do not have access to it.', 404);
    return { att, d, k: att.kind };
  };
  route('GET', '/api/finance/attachments/:id', 'finance', ({ user, params, query, ip, agent }) => {
    let found;
    try {
      found = attachment(user, params.id);
    } catch (err) {
      ctx.audit?.({ kind: 'refused', system: 'finance', action: 'Refused: download of a Finance attachment', actor: user, targetName: params.id, ip, agent, outcome: 'refused', detail: `GET /api/finance/attachments/${String(params.id).slice(0, 60)}` });
      throw err;
    }
    const { att, d, k } = found;
    const release = ctx.downloads ? ctx.downloads.enter({ user, ip }, att.size) : () => {};
    let bytes;
    try {
      bytes = blobs.get(att.blobId, att.sha256);
    } catch (err) {
      release();
      if (err instanceof BlobError) throw new HttpError(err.code === 'missing' ? 404 : 500, err.message);
      throw err;
    }
    ctx.audit?.({ kind: 'document', system: 'finance', action: 'Downloaded a Finance attachment', actor: user, target: { id: d.id, name: docName(k, d) }, ip, agent, detail: `${att.label} · ${att.name}` });
    const inline = query.view === '1' && INLINE_EXTS.has(att.ext);
    return {
      raw: bytes, type: att.mime, release,
      headers: {
        'Content-Disposition': contentDisposition(inline ? 'inline' : 'attachment', att.name),
        // Chrome will not show its PDF viewer in a sandboxed answer: a PDF opened in the browser gets every restriction but that.
        'Content-Security-Policy': `${inline && att.ext === 'pdf' ? '' : 'sandbox; '}default-src 'none'; img-src 'self'; style-src 'unsafe-inline'`,
        'X-Content-Type-Options': 'nosniff', 'X-Download-Options': 'noopen', 'Cache-Control': 'private, no-store', 'Cross-Origin-Resource-Policy': 'same-origin',
      },
    };
  }, { audit: false });
  route('DELETE', '/api/finance/attachments/:id', 'finance', ({ user, params }) => {
    const { att, d, k } = attachment(user, params.id);
    if (att.byId !== user.id) fail('Only the person who added a file removes it. Mark it superseded instead, with the reason.', 403);
    if (!KINDS[k].draft(d)) fail(`${docName(k, d)} is past its draft: its files are kept. Mark this one superseded instead, with the reason.`);
    D().finAttachments = atts().filter((x) => x !== att);
    fx.audit(user, `Removed ${att.label} (${att.name}) from draft ${docName(k, d)}`, { kind: 'attachment', ref: d.id });
    save();
    blobs.remove(att.blobId);
    return folderOut(user, k, d);
  });
  route('POST', '/api/finance/attachments/:id/supersede', 'finance', ({ user, params, body }) => {
    const { att, d, k } = attachment(user, params.id);
    if (att.superseded) fail('It is marked superseded already.');
    if (att.byId !== user.id && !userCan(user, 'finance.accounts')) fail('Only the person who added the file, or the accounting office, marks it superseded.', 403);
    const reason = text(body.reason, 300) || fail('Give the reason (for example, replaced by the signed copy).');
    att.superseded = { at: stamp(), by: user.name, byId: user.id, reason };
    fx.audit(user, `Marked ${att.label} (${att.name}) on ${docName(k, d)} superseded: ${reason}`, { kind: 'attachment', ref: d.id });
    save();
    return folderOut(user, k, d);
  }, { body: { reason: t.str(600) } });

  // ----- Tracking report -----
  // Where each document is now, how long it has been there, and how long each office had it.
  route('GET', '/api/finance/tracking', 'finance:finance.view', (a) => {
    const r = R();
    const byCode = new Map();
    for (const o of offices()) if (!byCode.has(o.code)) byCode.set(o.code, o); // the first, as find gives
    scope = { R: r, offices: byCode };
    try {
      return tracking(a);
    } finally {
      scope = null;
    }
  });
  function tracking({ user, query }) {
    const days = R().overdueDays;
    const groups = new Map();
    for (const e of routing()) {
      const key = `${e.kind}|${e.docId}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(e);
    }
    const all = [];
    for (const list of groups.values()) {
      list.sort((a, b) => a.at.localeCompare(b.at));
      const k = list[0].kind;
      const d = KINDS[k] && docOf(k, list[0].docId);
      if (!d) continue;
      const w = status(k, d, list);
      const st = stops(list);
      all.push({
        kind: k, kindLabel: DOC_KINDS[k].short, id: d.id, name: docName(k, d), what: KINDS[k].what(d), link: KINDS[k].link(d), docStatus: KINDS[k].status(d), closed: KINDS[k].closed(d),
        where: w, first: list[0].at, moves: list.length, stops: st.map((s) => ({ office: s.office, officeName: s.officeName, hours: s.hours, held: heldFor(s.hours), current: !s.leftAt })),
      });
    }
    const q = norm(query.q);
    const from = /^\d{4}-\d{2}-\d{2}$/.test(query.from || '') ? query.from : '';
    const to = /^\d{4}-\d{2}-\d{2}$/.test(query.to || '') ? query.to : '';
    const localDay = (iso) => {
      const x = new Date(iso);
      return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    };
    const rows = all.filter((r) => (query.all === '1' || (r.where.state !== 'filed' && !r.closed))
      && (!query.kind || r.kind === query.kind) && (!query.office || r.where.office === query.office)
      && (query.overdue !== '1' || r.where.overdue) && (!from || localDay(r.where.since) >= from) && (!to || localDay(r.where.since) <= to)
      && (!q || norm(`${r.name} ${r.what}`).includes(q)))
      .sort((a, b) => Number(b.where.overdue) - Number(a.where.overdue) || b.where.hours - a.where.hours);
    // Per office: what it holds now, what is on its way to it, and the average time it keeps a document.
    const summary = offices().map((o) => {
      const held = all.flatMap((r) => r.stops.filter((s) => s.office === o.code && !s.current));
      return {
        code: o.code, name: o.name,
        holding: all.filter((r) => !r.closed && r.where.state === 'with' && r.where.office === o.code).length,
        incoming: all.filter((r) => !r.closed && r.where.state === 'transit' && r.where.office === o.code).length,
        overdue: all.filter((r) => r.where.overdue && r.where.office === o.code).length,
        average: held.length ? heldFor(held.reduce((n, s) => n + s.hours, 0) / held.length) : '',
        done: held.length,
      };
    }).filter((s) => s.holding || s.incoming || s.done);
    // On its way to an office this person receives for (the cashier's inbox, and every office's).
    const mine = offices().filter((o) => o.permission && userCan(user, o.permission)).map((o) => o.code);
    const toReceive = all.filter((r) => !r.closed && r.where.state === 'transit' && mine.includes(r.where.office)).sort((a, b) => a.where.since.localeCompare(b.where.since));
    // The longest-held 300 rows unless the screen asks for more (total: how many match in all).
    const limit = Math.min(Math.max(Number.parseInt(query.limit, 10) || 300, 1), 10000);
    return { overdueDays: days, rows: rows.slice(0, limit), total: rows.length, summary, toReceive, offices: offices().map((o) => ({ code: o.code, name: o.name })), kinds: DOC_KIND_IDS.map((id) => ({ id, label: DOC_KINDS[id].label })) };
  }

  // ----- Settings (Finance settings → Routing & attachments) -----
  const settingsOut = () => ({ ...R(), types: TRANSACTION_TYPES, records: RECORDS, permissions: ROUTING_PERMISSIONS, defaults: DEFAULT_CHECKLISTS, responsibilityCenters: fx.S().offices.map((o) => ({ code: o.code, name: o.name })), maxAllowedMb: MAX_ATTACH_MB });
  route('GET', '/api/finance/routing/settings', 'finance:finance.view', () => settingsOut());
  route('PUT', '/api/finance/routing/settings', 'finance:finance.settings', ({ user, body }) => {
    const before = R();
    const next = { ...before };
    if (body.offices !== undefined) {
      if (!Array.isArray(body.offices)) fail('The routing offices must be a list.');
      const list = body.offices.map((o) => ({ code: text(o?.code, 20).toUpperCase(), name: text(o?.name, 120), permission: String(o?.permission || '') })).filter((o) => o.code || o.name);
      if (!list.length) fail('Keep at least one routing office.');
      for (const o of list) {
        if (!/^[A-Z0-9][A-Z0-9-]{0,19}$/.test(o.code) || !o.name) fail('Each routing office needs a code (letters, digits and dashes) and a name.');
        if (!ROUTING_PERMISSIONS.some(([p]) => p === o.permission)) fail(`Pick who receives for the ${o.name}.`);
        if (fx.S().offices.some((x) => x.code === o.code)) fail(`${o.code} is a responsibility center's code already (Funds & offices). Give the routing office another code.`);
      }
      if (new Set(list.map((o) => o.code)).size !== list.length) fail('Two routing offices have the same code.');
      const used = new Set(routing().flatMap((e) => [e.office, e.to]).filter(Boolean));
      const gone = before.offices.filter((o) => used.has(o.code) && !list.some((x) => x.code === o.code));
      if (gone.length) fail(`${gone.map((o) => o.name).join(', ')} ${gone.length === 1 ? 'is' : 'are'} in the routing log and cannot be removed. Rename instead.`);
      next.offices = list;
    }
    if (body.overdueDays !== undefined) {
      const n = Number(body.overdueDays);
      if (!Number.isInteger(n) || n < 1 || n > 60) fail('Days before a document is waiting too long: a whole number from 1 to 60.');
      next.overdueDays = n;
    }
    if (body.maxUploadMb !== undefined) {
      const n = Number(body.maxUploadMb);
      if (!Number.isInteger(n) || n < 1 || n > MAX_ATTACH_MB) fail(`The largest file: a whole number of MB from 1 to ${MAX_ATTACH_MB}.`);
      next.maxUploadMb = n;
    }
    if (body.checkAtBoxC !== undefined) next.checkAtBoxC = Boolean(body.checkAtBoxC);
    if (body.requestingPermission !== undefined) {
      const p = String(body.requestingPermission || '');
      if (p && !ROUTING_PERMISSIONS.some(([x]) => x === p)) fail('Pick who says Received for the requesting offices.');
      next.requestingPermission = p;
    }
    if (body.checklists !== undefined) {
      if (!body.checklists || typeof body.checklists !== 'object' || Array.isArray(body.checklists)) fail('The required attachments must be a list per transaction type.');
      const lists = { ...before.checklists };
      for (const [type, items] of Object.entries(body.checklists)) {
        if (!TRANSACTION_TYPE_IDS.includes(type)) fail('Unknown transaction type.');
        if (!Array.isArray(items) || items.length > 30) fail(`${typeLabel(type)}: at most 30 requirements.`);
        const seen = new Set();
        lists[type] = items.map((i) => {
          const label = text(i?.label, 200);
          if (!label) fail(`${typeLabel(type)}: each requirement needs a name.`);
          const record = RECORDS[i?.record] ? i.record : '';
          let id = /^[a-z0-9][a-z0-9-]{0,39}$/.test(String(i?.id || '')) ? i.id : norm(label).replace(/ /g, '-').slice(0, 40) || 'item';
          while (seen.has(id)) id = `${id.slice(0, 36)}-${seen.size}`;
          seen.add(id);
          return { id, label, required: Boolean(i?.required), ...(record ? { record } : {}) };
        }).filter((i) => i.label);
      }
      next.checklists = lists;
      next.reviewed = { at: stamp(), by: user.name };
    }
    fx.S().routing = next;
    fx.audit(user, 'Changed the routing and attachment settings', { kind: 'settings' });
    save();
    return settingsOut();
  }, { body: { offices: t.arr(t.obj({ code: t.str(40), name: t.str(240), permission: t.str(40) }), 60), overdueDays: t.any(), maxUploadMb: t.any(), checkAtBoxC: t.bool(), requestingPermission: t.str(40), checklists: t.any() } });

  // ----- Demo data: files on a few documents, and the routes of the vouchers -----
  function removeDemo() {
    for (const a of atts().filter((x) => x.demo)) blobs.remove(a.blobId);
    D().finAttachments = atts().filter((x) => !x.demo);
    D().finRouting = routing().filter((x) => !x.demo);
  }
  function addDemo(pdf) {
    removeDemo();
    const users = D().users.filter((u) => u.demo);
    const who = (username) => users.find((u) => u.username === username) || null;
    const acct = who('accountant.demo');
    const cash = who('cashier.demo');
    const sup = who('supply.demo');
    const head = who('head.demo');
    const bud = who('budget.demo');
    if (!acct || !cash || !sup || !head || !bud) return;
    const dvs = D().finDvs.filter((d) => d.demo);
    if (!dvs.length) return;
    // A time on a demo day (the documents' own dates), as the server would have stamped it.
    const at = (ymd, hhmm) => new Date(`${ymd}T${hhmm}:00`).toISOString();
    const addDays = (ymd, n) => {
      const [y, m, dd] = ymd.split('-').map(Number);
      const x = new Date(y, m - 1, dd + n);
      return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    };
    const today = ctx.today();
    const notAfter = (ymd) => (ymd > today ? today : ymd);
    const log = (k, d, steps) => {
      for (const [action, office, ymd, hhmm, u, remarks = '', to = ''] of steps) {
        routing().push({ id: randomUUID(), kind: k, docId: d.id, action, office, to, at: at(notAfter(ymd), hhmm), by: u.name, byId: u.id, remarks, demo: true });
      }
    };
    const file = (k, d, label, reqId, name, lines, u, ymd, hhmm, extra = {}) => {
      const buf = pdf(label, lines);
      const s = blobs.put(buf);
      const a = { id: randomUUID(), kind: k, docId: d.id, label, reqId, name, ext: 'pdf', family: 'pdf', mime: 'application/pdf', size: s.size, sha256: s.sha256, blobId: s.blobId, at: at(notAfter(ymd), hhmm), by: u.name, byId: u.id, note: '', superseded: null, demo: true, ...extra };
      atts().push(a);
      return a;
    };
    const supplier = (d) => fx.cardName(d.supplierId || d.payeeId);

    // 1. Office supplies (paid): the whole chain carries its papers, and the voucher went round the offices.
    const paidPo = dvs.find((d) => d.status === 'paid' && d.iarId && d.orsId);
    if (paidPo) {
      const iar = docOf('iar', paidPo.iarId);
      const ors = docOf('ors', paidPo.orsId);
      const po = ors?.source?.kind === 'po' ? docOf('po', ors.source.id) : null;
      const pr = po ? docOf('pr', po.prId) : null;
      if (pr) {
        const requester = D().users.find((u) => u.id === pr.requestedBy?.userId) || sup;
        file('pr', pr, 'Technical specifications', '', 'Specifications - office and laboratory supplies.pdf', ['Bond paper A4 and legal, 80gsm', 'Ballpens, printer ink, folders', `For ${fx.office(pr.office)?.name || pr.office}`], requester, pr.date, '09:05');
        log('pr', pr, [['forwarded', pr.office, pr.date, '09:20', requester, 'For approval', 'HEAD'], ['received', 'HEAD', pr.date, '10:40', head], ['forwarded', 'HEAD', addDays(pr.date, 1), '15:00', head, 'Approved', 'SUPPLY'], ['received', 'SUPPLY', addDays(pr.date, 2), '08:30', sup], ['filed', 'SUPPLY', addDays(pr.date, 3), '16:00', sup, 'PO prepared']]);
      }
      if (po) file('po', po, 'Abstract of quotations or canvass (or the BAC resolution and notice of award)', 'abstract', `Abstract of quotations - PO ${po.no}.pdf`, ['Three quotations canvassed', `Lowest calculated: ${supplier(po)}`, 'Small Value Procurement'], sup, po.date, '10:15');
      if (iar) {
        const old = file('iar', iar, 'Sales invoice or official receipt', 'invoice', `Sales invoice ${iar.invoiceNo || ''} (unsigned scan).pdf`, ['Scanned before it was signed'], sup, iar.date, '14:00');
        old.superseded = { at: at(notAfter(iar.date), '15:30'), by: sup.name, byId: sup.id, reason: 'Replaced by the signed copy' };
        file('iar', iar, 'Sales invoice or official receipt', 'invoice', `Sales invoice ${iar.invoiceNo || ''}.pdf`, [`${supplier(iar)}`, `Invoice ${iar.invoiceNo || ''}`, `Amount: PHP ${iar.total.toLocaleString('en-PH', { minimumFractionDigits: 2 })}`], sup, iar.date, '15:25');
        file('iar', iar, 'Delivery receipt', 'delivery', `Delivery receipt - IAR ${iar.no}.pdf`, ['Delivered complete and in good condition'], sup, iar.date, '15:27');
        log('iar', iar, [['received', 'INSPECT', iar.date, '13:30', sup, 'Delivery inspected'], ['forwarded', 'INSPECT', iar.date, '15:35', sup, 'With the invoice and delivery receipt', 'ACCOUNTING'], ['received', 'ACCOUNTING', addDays(iar.date, 1), '08:35', acct], ['filed', 'ACCOUNTING', addDays(iar.date, 1), '09:00', acct, 'Attached to the voucher']]);
      }
      const paid = paidPo.paidDate || paidPo.date;
      log('dv', paidPo, [
        ['forwarded', 'CASHIER', paidPo.date, '15:10', cash, 'With PO, IAR and invoice', 'ACCOUNTING'], ['received', 'ACCOUNTING', addDays(paidPo.date, 1), '08:35', acct],
        ['forwarded', 'ACCOUNTING', addDays(paidPo.date, 1), '16:20', acct, 'Box C signed', 'HEAD'], ['received', 'HEAD', addDays(paidPo.date, 2), '09:05', head],
        ['forwarded', 'HEAD', addDays(paidPo.date, 2), '14:45', head, 'Box D signed', 'CASHIER'], ['received', 'CASHIER', addDays(paidPo.date, 2), '15:30', cash, 'Check prepared'],
        ['forwarded', 'CASHIER', paid, '16:10', cash, 'Paid; check released', 'ACCOUNTING'], ['received', 'ACCOUNTING', addDays(paid, 1), '08:20', acct], ['filed', 'ACCOUNTING', addDays(paid, 1), '09:00', acct, 'Filed with the JEV'],
      ].sort((x, y) => `${x[2]}${x[3]}`.localeCompare(`${y[2]}${y[3]}`)));
      paidPo.docsComplete = true;
      paidPo.boxCCheck = { type: 'goods', typeLabel: typeLabel('goods'), missing: [], incomplete: false, reason: '', at: at(notAfter(addDays(paidPo.date, 1)), '16:15'), by: acct.name };
    }

    // 2. Agricultural supplies: certified, then with the head's office for Box D longer than it should be.
    const atHead = dvs.find((d) => d.status === 'certified');
    if (atHead) {
      const iar = docOf('iar', atHead.iarId);
      if (iar) file('iar', iar, 'Delivery receipt', 'delivery', `Delivery receipt ${iar.invoiceNo || ''}.pdf`, [`${supplier(iar)}`, 'Partial delivery: fertilizer 40 bags, seeds 25 bags'], sup, iar.date, '11:10');
      if (iar) file('iar', iar, 'Sales invoice or official receipt', 'invoice', `Charge invoice - ${supplier(iar)}.pdf`, [`Amount: PHP ${iar.total.toLocaleString('en-PH', { minimumFractionDigits: 2 })}`], sup, iar.date, '11:12');
      const cert = addDays(atHead.date, 2);
      log('dv', atHead, [
        ['forwarded', 'CASHIER', atHead.date, '14:20', cash, 'With PO, IAR and the delivery receipt', 'ACCOUNTING'], ['received', 'ACCOUNTING', addDays(atHead.date, 1), '08:40', acct],
        ['forwarded', 'ACCOUNTING', cert, '15:10', acct, 'Box C signed', 'HEAD'], ['received', 'HEAD', addDays(cert, 1), '09:15', head, 'For Box D'],
      ]);
      // Certified with the abstract lacking: the printed voucher says so beside Box C.
      atHead.docsComplete = false;
      atHead.boxCCheck = { type: 'goods', typeLabel: typeLabel('goods'), missing: ['Abstract of quotations or canvass (or the BAC resolution and notice of award)'], incomplete: true, reason: 'The abstract is with the BAC Secretariat; paper copy attached to the voucher', at: at(notAfter(cert), '15:05'), by: acct.name };
    }

    // 3. Janitorial services for the enrollment period: with the accounting office for Box C, one paper missing.
    const forBoxC = dvs.find((d) => d.status === 'draft' && d.submitted && d.nature === 'services');
    if (forBoxC) {
      file('dv', forBoxC, 'Statement of account or billing', 'billing', `Billing - ${supplier(forBoxC)}.pdf`, ['Additional janitorial personnel, enrollment period', `Amount: PHP ${forBoxC.gross.toLocaleString('en-PH', { minimumFractionDigits: 2 })}`], cash, forBoxC.date, '10:30');
      file('dv', forBoxC, 'Contract or job order', 'contract', `Job order - ${supplier(forBoxC)}.pdf`, ['Six janitors, two weeks', 'Approved by the Chief Administrative Officer'], cash, forBoxC.date, '10:32');
      log('dv', forBoxC, [['received', 'CASHIER', forBoxC.date, '10:20', cash, 'From the cooperative: billing and job order'], ['forwarded', 'CASHIER', forBoxC.date, '11:00', cash, 'Certificate of service to follow', 'ACCOUNTING'], ['received', 'ACCOUNTING', forBoxC.date, '13:45', acct]]);
    }

    // 4. Travel cash advance (paid): the travel order and itinerary on the voucher; the cashier received it after Box D.
    const travel = dvs.find((d) => d.kind === 'advance' && d.advanceType === 'travel');
    if (travel) {
      file('dv', travel, 'Approved office order or travel order', 'travel-order', 'Travel order.pdf', ['Travel to Manila: national ICT educators conference', 'Approved by the University President'], cash, travel.date, '08:50');
      file('dv', travel, 'Approved itinerary of travel', 'itinerary', 'Itinerary of travel.pdf', ['Day 1: travel to Manila', 'Days 2-3: conference', 'Day 4: return'], cash, travel.date, '08:52');
      log('dv', travel, [['forwarded', 'CASHIER', travel.date, '09:00', cash, '', 'ACCOUNTING'], ['received', 'ACCOUNTING', travel.date, '10:10', acct], ['forwarded', 'ACCOUNTING', travel.date, '11:30', acct, 'Box C signed', 'HEAD'], ['received', 'HEAD', travel.date, '13:00', head], ['forwarded', 'HEAD', travel.date, '14:00', head, 'Box D signed', 'CASHIER'], ['received', 'CASHIER', travel.date, '14:25', cash, 'Check prepared'],
        ['forwarded', 'CASHIER', travel.paidDate || travel.date, '15:40', cash, 'Paid; check released', 'ACCOUNTING'], ['received', 'ACCOUNTING', addDays(travel.paidDate || travel.date, 1), '08:30', acct], ['filed', 'ACCOUNTING', addDays(travel.paidDate || travel.date, 1), '09:10', acct, 'Recorded and filed; liquidation due after the trip']]);
      travel.docsComplete = true;
      travel.boxCCheck = { type: 'ca-travel', typeLabel: typeLabel('ca-travel'), missing: [], incomplete: false, reason: '', at: at(notAfter(travel.date), '11:25'), by: acct.name };
    }
    // The special disbursing officer's advance: its liquidation carries the receipts.
    const liq = D().finLiquidations.find((l) => l.demo && l.expenses > 0);
    if (liq) file('liq', liq, 'Official receipts or other proof of the amount', 'proof', 'Meals - official receipts.pdf', ['Meals for 52 athletes and coaches, 3 days', 'Official receipts from the caterer'], acct, liq.date, '10:00');

    // 5. A purchase request on its way to the head's office, and an ORS with the budget office.
    const prWaiting = D().finPrs.find((p) => p.demo && p.status === 'submitted');
    if (prWaiting) {
      const requester = D().users.find((u) => u.id === prWaiting.requestedBy?.userId) || sup;
      log('pr', prWaiting, [['forwarded', prWaiting.office, prWaiting.date, '13:30', requester, 'For approval', 'HEAD']]);
    }
    const orsWaiting = D().finObligations.find((o) => o.demo && o.status === 'draft' && o.submitted);
    if (orsWaiting) log('ors', orsWaiting, [['received', 'BUDGET', orsWaiting.date, '09:40', bud, 'For Box B']]);

    // The routing settings are left as they are: asking for a reason at Box C stays the school's
    // choice (Finance settings → Routing & attachments), so the demo does not switch it on.
  }

  // Where a document is now (the dashboard: who holds a voucher, and since when), or null when its route is not recorded.
  const where = (k, d) => (d && KINDS[k] ? status(k, d) : null);
  return { addDemo, removeDemo, blobs, dir: filesDir, checklist, where, stops: (k, d) => (d && KINDS[k] ? stops(entriesOf(k, d.id)) : []), overdueDays: () => R().overdueDays, officeName: (code) => officeName(code) };
}

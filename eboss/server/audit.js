// The audit trail: who did what, to which record, when. Each entry carries the hash of the one before
// it, so an entry changed, removed or moved breaks the chain and the Audit page says where.
import { createHash } from 'node:crypto';

const hashOf = (e) => createHash('sha256').update(JSON.stringify([e.seq, e.at, e.actorId, e.actor, e.role, e.action, e.record, e.detail, e.prev])).digest('hex');
export function createAudit(db, clock) {
  return {
    record(user, action, record = '', detail = '') {
      const log = db.data.audit;
      const last = log.at(-1);
      const e = { seq: (last?.seq || 0) + 1, at: clock().toISOString(), actorId: user?.id || '', actor: user?.name || 'Visitor', role: user?.role || '', action, record, detail: String(detail).slice(0, 400), prev: last?.hash || '' };
      e.hash = hashOf(e);
      log.push(e);
    },
    verify() {
      let prev = '';
      for (const [i, e] of db.data.audit.entries()) {
        if (e.seq !== i + 1 || e.prev !== prev || hashOf(e) !== e.hash) return { ok: false, brokenAt: i + 1, count: db.data.audit.length };
        prev = e.hash;
      }
      return { ok: true, count: db.data.audit.length };
    },
  };
}

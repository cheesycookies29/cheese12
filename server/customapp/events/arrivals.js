// CUSTOM APP → events: telling the event's staff about each guest who checks in on the guest page and
// waits for a table (0.84, pick your name): a bell notification (server/notifications.js) for every
// account on the event's staff and its Super Administrator, linking to that guest in Find guest.
//
// A busy night cannot flood anyone:
//  - at most one notification per check-in (a guest whose check-in is undone and who checks in
//    again is told again, as a new arrival);
//  - at most ARRIVAL_NOTIFY.perMinute single notifications per event in any minute; past that, the
//    arrivals wait and go as one summary ("12 more guests … are waiting for a table") at the end of
//    that minute, linking to Find guest → Waiting for a table;
//  - each person keeps at most keepPerPerson of these (the oldest go first), so they never push the
//    person's other notifications out of the bell (notify() keeps 200 per person in all).
// Nothing here is in the way of a check-in: it runs after commit() has saved it, and the notifications
// are saved at most once every saveEveryMs (a commit in between saves them anyway).
import { notify } from '../../notifications.js';

export const ARRIVAL_NOTIFY = Object.freeze({ perMinute: 10, windowMs: 60000, keepPerPerson: 60, saveEveryMs: 2000, keepGuests: 20000 });
export const ARRIVAL_KIND = 'customapp.arrival';

// "Juan DELA CRUZ (Northbay Bank)": the first name as stored, the surname in capitals.
export const arrivalName = (g) => `${[g.name?.first || '', String(g.name?.last || '').toLocaleUpperCase('en-PH')].filter(Boolean).join(' ')}${g.company ? ` (${g.company})` : ''}`;

export function createArrivalNotifier(db, { now = () => Date.now(), timers = true } = {}) {
  const told = new Map(); // eventId → Set(guestId|arrival time)
  const sent = new Map(); // eventId → [ms] of notifications sent (single or summary)
  const waiting = new Map(); // eventId → { ev, list: [{ name, walkIn }], timer }
  let saveTimer = null;
  const stats = { single: 0, summaries: 0, summarised: 0 };

  const saveSoon = () => {
    if (!timers) return db.save();
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      try {
        db.save();
      } catch (err) {
        console.error('Arrival notifications not saved:', err.message);
      }
    }, ARRIVAL_NOTIFY.saveEveryMs);
    saveTimer.unref?.();
  };
  // Every account on the event's staff, and its Super Administrator (notify() skips accounts that are off).
  const recipients = (ev) => [ev.superAdminUserId, ...(ev.staff || []).filter((s) => s.active !== false).map((s) => s.userId)].filter(Boolean);
  // Each person keeps the newest keepPerPerson arrival notifications.
  function trim(userIds) {
    const list = db.data.notifications || [];
    const mine = new Map();
    for (const n of list) if (n.kind === ARRIVAL_KIND && userIds.includes(n.userId)) (mine.get(n.userId) || mine.set(n.userId, []).get(n.userId)).push(n);
    const drop = new Set();
    for (const rows of mine.values()) if (rows.length > ARRIVAL_NOTIFY.keepPerPerson) rows.sort((a, b) => a.at.localeCompare(b.at)).slice(0, rows.length - ARRIVAL_NOTIFY.keepPerPerson).forEach((n) => drop.add(n));
    if (drop.size) db.data.notifications = list.filter((n) => !drop.has(n));
  }
  function send(ev, entry) {
    const to = recipients(ev);
    const rows = notify(db, to, { module: 'customapp', kind: ARRIVAL_KIND, ...entry }, { at: new Date(now()).toISOString(), demo: Boolean(ev.demo) });
    trim(to);
    const list = (sent.get(ev.id) || []).filter((t) => now() - t < ARRIVAL_NOTIFY.windowMs);
    list.push(now());
    sent.set(ev.id, list);
    saveSoon();
    return rows;
  }
  // The summary of the arrivals that waited, then nothing waits.
  function flush(eventId = null) {
    for (const [id, w] of [...waiting]) {
      if (eventId && id !== eventId) continue;
      clearTimeout(w.timer);
      waiting.delete(id);
      if (!w.list.length) continue;
      const n = w.list.length;
      const names = w.list.slice(0, 2).map((x) => x.name);
      const walkIns = w.list.filter((x) => x.walkIn).length;
      send(w.ev, {
        title: `${n} more guest${n === 1 ? '' : 's'} checked in on the guest page and ${n === 1 ? 'is' : 'are'} waiting for a table`,
        body: `${names.join(', ')}${n > names.length ? ` and ${n - names.length} more` : ''}${walkIns ? ` (${walkIns} walk-in${walkIns === 1 ? '' : 's'})` : ''} · ${w.ev.name}`,
        link: `#/customapp/find?e=${w.ev.id}&status=waiting`,
      });
      stats.summaries++;
      stats.summarised += n;
    }
  }
  // A guest checked in on the guest page with no table yet. walkIn: they added themselves.
  function arrival(ev, g, { walkIn = false } = {}) {
    if (!ev || !g) return null;
    const seen = told.get(ev.id) || told.set(ev.id, new Set()).get(ev.id);
    // Once per check-in (security review L2): a guest whose check-in was undone and who checks in
    // again is told again.
    const once = `${g.id}|${g.arrival?.at || ''}`;
    if (seen.has(once)) return null;
    seen.add(once);
    if (seen.size > ARRIVAL_NOTIFY.keepGuests) seen.delete(seen.values().next().value);
    const name = arrivalName(g);
    // A summary that is due (its timer has not run yet) goes first.
    if (waiting.get(ev.id) && now() >= waiting.get(ev.id).due) flush(ev.id);
    const recent = (sent.get(ev.id) || []).filter((t) => now() - t < ARRIVAL_NOTIFY.windowMs);
    const queued = waiting.get(ev.id);
    if (recent.length < ARRIVAL_NOTIFY.perMinute && !queued) {
      send(ev, {
        title: walkIn ? `Walk-in ${name} is waiting for a table` : `${name} checked in on the guest page and is waiting for a table`,
        body: `${walkIn ? 'Added themselves on the guest page (walk-in, venue QR)' : 'Picked their name on the guest page'} · ${ev.name}. Open to seat them.`,
        link: `#/customapp/find?e=${ev.id}&status=waiting&guest=${g.id}`,
      });
      stats.single++;
      return 'single';
    }
    // Past the minute's share: one summary when the oldest of the minute's notifications is a minute old.
    const w = queued || { ev, list: [], timer: null, due: 0 };
    w.ev = ev;
    w.list.push({ name, walkIn, guestId: g.id });
    if (!queued) {
      waiting.set(ev.id, w);
      const due = recent.length ? Math.max(0, recent[0] + ARRIVAL_NOTIFY.windowMs - now()) : ARRIVAL_NOTIFY.windowMs;
      w.due = now() + due;
      if (timers) {
        w.timer = setTimeout(() => flush(ev.id), due);
        w.timer.unref?.();
      }
    }
    return 'queued';
  }
  // The guest cancelled their own check-in (0.85.4): their notification leaves every bell, and they
  // leave a summary that has not gone yet. A new check-in is told again as a new arrival.
  function withdraw(ev, guestId) {
    const w = waiting.get(ev.id);
    if (w) w.list = w.list.filter((x) => x.guestId !== guestId);
    const link = `&guest=${guestId}`;
    const before = (db.data.notifications || []).length;
    db.data.notifications = (db.data.notifications || []).filter((n) => !(n.kind === ARRIVAL_KIND && String(n.link || '').endsWith(link)));
    if (db.data.notifications.length !== before) saveSoon();
  }
  const stop = () => {
    for (const w of waiting.values()) clearTimeout(w.timer);
    if (saveTimer) clearTimeout(saveTimer);
  };
  return { arrival, withdraw, flush, stop, stats, waiting };
}

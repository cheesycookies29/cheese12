// CUSTOM APP → Events: live updates for the staff screens (US-019), by short poll. The screen asks
// GET …/changes?since=<seq> and the server answers at once: "unchanged" (a few bytes), or the board.
// The server says how long to wait before asking again (pollMs, about 2 s for staff, more under
// load). The poll pauses while the tab is hidden and asks at once when it is shown again; offline,
// it waits longer each time. The sticky bar says how old the screen is ("Last updated 2 s ago")
// and, after 15 seconds without an answer, turns amber and says "Reconnecting…".
import { api } from '../api.js';
import { chime, listenForUnlock } from '../chime.js';

export const STALE_MS = 15000;

// Sound (0.85.4): a chime when a guest checks in and waits for a table, and another when a seated
// guest moves to another table, on My queue and the room plan, whoever did it. Each browser can
// turn it off with the bar's Sound button (kept in this browser). Nothing sounds on the first
// board (what was already there), and a guest sent back to waiting does not count as a check-in;
// a guest who checks in again (after cancelling, or an undone check-in) does: an arrival is the
// guest and their check-in time.
const SOUND_KEY = 'ca-sound';
export const soundOn = () => {
  try {
    return localStorage.getItem(SOUND_KEY) !== 'off';
  } catch {
    return true;
  }
};
let unlockListening = false;
export function soundWatch() {
  let seats = null;
  const everWaiting = new Set();
  return (b) => {
    if (!b) return null;
    const waiting = (b.waiting || []).map((g) => `${g.id || g.guestId}|${g.waitingSince || g.arrivedAt || ''}`);
    const now = new Map();
    for (const g of b.seated || []) if (g.seat?.tableId) now.set(g.id, g.seat.tableId);
    for (const t of b.tables || []) for (const c of [...(t.chairs || []), ...(t.unnumbered || [])]) if (c.guestId) now.set(c.guestId, t.id);
    let kind = null;
    if (seats) {
      if (waiting.some((id) => !everWaiting.has(id))) kind = 'arrival';
      else if ([...now].some(([id, t]) => seats.has(id) && seats.get(id) !== t)) kind = 'moved';
    }
    for (const id of waiting) everWaiting.add(id);
    seats = now;
    if (kind && soundOn()) chime(kind, { vibrate: false });
    return kind;
  };
}
// The bar's Sound on / off button.
function soundButton(bar) {
  if (!bar || bar.querySelector('[data-sound]')) return;
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'ca-sound';
  b.dataset.sound = '';
  const paint = () => {
    const on = soundOn();
    b.textContent = on ? 'Sound on' : 'Sound off';
    b.setAttribute('aria-pressed', String(on));
    b.title = on ? 'A chime when a guest checks in or moves table. Tap to turn it off in this browser.' : 'Tap for a chime when a guest checks in or moves table.';
  };
  b.addEventListener('click', () => {
    try {
      localStorage.setItem(SOUND_KEY, soundOn() ? 'off' : 'on');
    } catch {}
    paint();
    if (soundOn()) chime('arrival', { vibrate: false });
  });
  paint();
  bar.append(b);
}

// url: the changes address without since; onBoard(board, reply): a new board; bar: the element
// whose text and class show the age. Returns { stop, now (ask at once), seq () }.
export function livePoll(url, { onBoard, bar = null, initialSeq = null, sound = false }) {
  const listen = sound ? soundWatch() : null;
  if (sound) {
    soundButton(bar);
    if (!unlockListening) listenForUnlock();
    unlockListening = true;
  }
  let seq = initialSeq;
  let timer = 0;
  let tick = 0;
  let stopped = false;
  let lastOk = Date.now();
  let wait = 2000;
  let failures = 0;
  const sep = url.includes('?') ? '&' : '?';
  const showAge = () => {
    if (!bar || !bar.isConnected) return;
    const age = Math.round((Date.now() - lastOk) / 1000);
    const stale = Date.now() - lastOk >= STALE_MS;
    bar.classList.toggle('stale', stale);
    const text = stale ? 'Reconnecting…' : `Last updated ${age < 1 ? 'just now' : `${age} s ago`}`;
    const el = bar.querySelector('[data-age]') || bar;
    if (el.textContent !== text) el.textContent = text;
  };
  const schedule = (ms) => {
    clearTimeout(timer);
    if (stopped || document.hidden) return;
    timer = setTimeout(ask, ms);
  };
  async function ask() {
    if (stopped || document.hidden) return;
    try {
      const r = await api.get(`${url}${seq != null ? `${sep}since=${seq}` : ''}`);
      if (stopped) return;
      lastOk = Date.now();
      failures = 0;
      wait = r.pollMs || 2000;
      if (!r.unchanged) {
        seq = r.seq;
        listen?.(r.board);
        await onBoard(r.board, r);
      }
      showAge();
      schedule(wait);
    } catch (err) {
      if (stopped) return;
      // A refusal (the account was taken off the event) stops; a lost connection tries again, slower.
      if (err.status && err.status !== 503 && err.status < 500 && err.status !== 429) {
        stopped = true;
        return onBoard(null, { error: err });
      }
      failures += 1;
      showAge();
      schedule(Math.min(30000, wait * 2 ** Math.min(failures, 4)));
    }
  }
  const onVisible = () => {
    if (document.hidden) clearTimeout(timer);
    else ask();
  };
  const onOnline = () => ask();
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', onOnline);
  tick = setInterval(showAge, 1000);
  ask();
  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
      clearInterval(tick);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
    },
    now: () => ask(),
    seq: () => seq,
    // After this screen's own change: the next answer is the board as it is now.
    reset() {
      seq = null;
      ask();
    },
  };
}

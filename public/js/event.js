// An event's guest page, /event/<code> (CUSTOM APP, 0.72): a guest types their surname and the last 4
// digits of their mobile (or their full email) and is checked in; the page then shows their table (never
// the chair number: that is for staff, 0.84.8) as soon as staff choose it, and keeps showing it after a reload. When the event's Guest check-in
// switch is on "First and last name (guest list)" (0.76; 0.83.1), the guest types their first and
// last name as on their invitation: a name on the uploaded guest list checks that guest in and the
// page waits for the table as above; any other name gets the desk code like every other failure.
// On "Pick your name from the list (venue QR only)" (0.84), only a phone that scanned the reception
// QR (its presence key) can check in: the guest types any part of their name, the list of
// guests not yet here narrows to theirs (0.84.8; "SURNAME, First name"), they tap it
// and "Yes, this is me"; or taps "I'm a walk-in" and types their surname,
// first name and company. Either way the page then shows PENDING SEATING, and the table once staff
// choose it. The phone's device id (random, kept in this browser) goes with each of these requests.
//
// States: closed ("Registration opens at 6:00 PM.", no inputs), verify, pending (after 4 minutes it
// adds that the desk can help), seated (the table number in large type), referred (a code to show at
// the desk) and offline (the last status, and that it will update). Anything that goes wrong points
// to a person at the desk; the page never says "not found", "invalid" or "already checked in".
//
// The status token: the server's answer to a check-in. It is kept in the address after # (#s=…,
// which browsers never send to a server) and in this browser's storage, and sent only in the
// X-Event-Token header. The reception QR may carry a presence key (#k=…), sent with the check-in.
//
// A personal invitation (0.74) opens this page as /event/<code>#i=<token>: the guest's name, the
// event, and "Yes, I will attend" / "No, I can't attend" (changeable until replies close); a Yes
// shows the seat reserved for them, or that their table follows by email. On the night the same
// link offers Check in, with no surname to type, then shows the table. The invitation token stays
// in the address after # (so a reload works), is sent only in the X-Event-Invite header, and is
// never put in this browser's storage (an usher's phone may open many guests' links).
const code = (location.pathname.match(/^\/event\/([a-z0-9-]+)/) || [])[1] || '';
const api = `/api/public/event/${code}`;
const box = document.getElementById('box');
const updatedEl = document.getElementById('updated');
const STORE = `ca-ev:${code}`;
const KEY = `ca-k:${code}`;
const STILL_MS = 4 * 60000;

import { renderRich } from '/shared/richtext.js';
import { chime, listenForUnlock } from '/js/chime.js';

// A chime (and a buzz) when the check-in goes through, when the table is ready and when it changes
// (0.85.4); sound starts with the guest's first tap. "Cancel my check-in" while PENDING SEATING.
listenForUnlock();
let cancelAsk = false;
let cancelBusy = false;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const clock = (d) => new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit', hour12: true }).format(d);
const store = {
  get: (k, s = localStorage) => { try { return s.getItem(k); } catch { return null; } },
  set: (k, v, s = localStorage) => { try { s.setItem(k, v); } catch {} },
  del: (k, s = localStorage) => { try { s.removeItem(k); } catch {} },
};

// What the address carries after #: s=<token> or k=<presence key>.
const frag = new URLSearchParams(location.hash.slice(1));
if (frag.get('k')) {
  store.set(KEY, frag.get('k'), sessionStorage);
  history.replaceState(null, '', location.pathname);
}
const invite = /^[A-Za-z0-9_-]{43}$/.test(frag.get('i') || '') ? frag.get('i') : '';
let token = invite ? '' : frag.get('s') || store.get(STORE) || '';
let last = null; // the last status shown
let timer = 0;
let seq = null;
let backoff = 0;
let pendingSince = Number(store.get(`${STORE}:pending`)) || 0;

// The small gold line over the event's name in the Ink band (0.84.7): what this page is for now.
const kicker = (t) => {
  const k = document.getElementById('ev-kicker');
  if (k) k.textContent = t;
};
function show(html, { focus = true } = {}) {
  // The status region announces each new screen; the name list turns it off while it updates (0.84).
  box.setAttribute('aria-live', 'polite');
  box.innerHTML = html;
  if (focus) box.querySelector('h1')?.focus({ preventScroll: false });
}
const stamp = (offline = false) => {
  updatedEl.textContent = offline ? `Last updated ${clock(new Date(last?.at || Date.now()))}. Will update when you reconnect.` : `Updated ${clock(new Date())}`;
};

const desk = (extra = '') => show(`<h1 tabindex="-1">Please see the registration desk.</h1><p>A staff member will check you in and show you to your table.</p>${extra}`);

function render(st, { focus = true, at = Date.now(), moved = false } = {}) {
  last = { ...st, at };
  store.set(`${STORE}:last`, JSON.stringify(last));
  const name = st.title || st.firstName || '';
  kicker(st.state === 'seated' ? 'Your table' : 'Guest check-in');
  if (st.state !== 'pending') cancelAsk = false;
  if (st.state === 'seated') {
    store.del(`${STORE}:pending`);
    // "Your table: TABLE 5" (in capitals by the style, 0.84); the chair number is for staff (0.84.8).
    show(`<p class="tag seated" id="st-tag">SEATED</p><h1 tabindex="-1">Welcome${name ? `, ${esc(name)}` : ''}.</h1><p>Your table:</p><span class="big" id="table-no">Table ${esc(st.table)}</span>${moved ? '<p class="note" id="moved-line">Your table has changed.</p>' : ''}${st.emailed ? '<p class="ok" id="mail-line">We have emailed your table to you as well.</p>' : '<p class="ok" id="mail-line">Screenshot this screen to show the usher.</p>'}<p class="keep" id="keep-open">Keep this page open in your browser: if your table changes, it updates here.</p>`, { focus });
  } else if (st.state === 'pending') {
    if (!pendingSince) {
      pendingSince = Date.now();
      store.set(`${STORE}:pending`, String(pendingSince));
    }
    const still = Date.now() - pendingSince >= STILL_MS;
    show(`<p class="tag pending" id="st-tag">PENDING SEATING</p><h1 tabindex="-1">You're checked in${name ? `, ${esc(name)}` : ''}.</h1><p id="st-line">We're choosing your table. This page updates by itself and plays a sound when your table is ready.</p>${still ? '<p class="note">Still choosing. A staff member can help at the desk.</p>' : ''}${cancelBox()}`, { focus });
    wireCancel(() => fetch(`${api}/cancel`, { method: 'POST', headers: { 'X-Event-Token': token, 'Content-Type': 'application/json' }, body: '{}', cache: 'no-store', referrerPolicy: 'no-referrer' }), () => render(last, { focus: false }), cancelled);
  } else desk();
}

// "Cancel my check-in" (0.85.4): asked once more, then the server ends it; staff have not seated the
// guest yet (if they just did, the page shows the table instead).
const cancelBox = () => (cancelAsk ? `<div class="ask" id="cancel-ask" role="group" aria-labelledby="cancel-q"><p id="cancel-q"><strong>Cancel your check-in?</strong> You will leave the queue for a table and can check in again.</p><button type="button" class="secondary" id="cancel-yes">Yes, cancel my check-in</button><button type="button" class="link" id="cancel-no">Keep me checked in</button></div>`
  : '<button type="button" class="link" id="cancel-ci">Cancel my check-in</button>');
function wireCancel(send, redraw, done) {
  document.getElementById('cancel-ci')?.addEventListener('click', () => {
    cancelAsk = true;
    redraw();
    document.getElementById('cancel-yes')?.focus();
  });
  document.getElementById('cancel-no')?.addEventListener('click', () => {
    cancelAsk = false;
    redraw();
  });
  document.getElementById('cancel-yes')?.addEventListener('click', async (e) => {
    if (cancelBusy) return;
    cancelBusy = true;
    e.currentTarget.disabled = true;
    e.currentTarget.textContent = 'Cancelling…';
    clearTimeout(timer);
    clearTimeout(inviteTimer);
    let out = null;
    try {
      const r = await send();
      if (r.ok) out = await r.json();
    } catch {}
    cancelAsk = false;
    cancelBusy = false;
    done(out);
  });
}
const forget = () => {
  store.del(STORE);
  store.del(`${STORE}:last`);
  store.del(`${STORE}:pending`);
  if (location.hash.includes('s=')) history.replaceState(null, '', location.pathname);
  token = '';
  last = null;
  pendingSince = 0;
  clearTimeout(timer);
};
function cancelled(out) {
  if (out?.state === 'cancelled') {
    forget();
    kicker('Guest check-in');
    show('<h1 tabindex="-1">Your check-in is cancelled.</h1><p>You are no longer waiting for a table. Check in again when you are ready, or go to the registration desk.</p><button type="button" id="again">Check in again</button>');
    document.getElementById('again').addEventListener('click', () => start());
  } else if (out?.state === 'seated' || out?.state === 'pending') {
    seq = out.seq;
    render(out);
    if (out.state === 'seated') chime('seated');
    schedule(out.pollMs || 4000);
  } else if (out?.state === 'see_desk') {
    forget();
    desk();
  } else {
    show('<h1 tabindex="-1">Your check-in was not cancelled.</h1><p>Please try again in a moment, or go to the registration desk.</p><button type="button" id="again">Back</button>');
    schedule(4000);
    document.getElementById('again').addEventListener('click', () => (last ? render(last) : start()));
  }
}

// ----- The status, asked again every pollMs (the server says how often) -----
function schedule(ms) {
  clearTimeout(timer);
  if (document.hidden) return;
  timer = setTimeout(poll, ms);
}
async function poll() {
  if (!token || document.hidden) return;
  // A reply for a token the page has since dropped (the guest cancelled meanwhile) is ignored.
  const asked = token;
  try {
    const r = await fetch(`${api}/status${seq != null ? `?since=${seq}` : ''}`, { headers: { 'X-Event-Token': token }, cache: 'no-store', referrerPolicy: 'no-referrer' });
    if (!r.ok) throw new Error(String(r.status));
    const st = await r.json();
    if (token !== asked || cancelBusy) return;
    backoff = 0;
    if (!st.unchanged) {
      const changed = !last || last.state !== st.state || last.table !== st.table;
      seq = st.seq;
      if (st.state === 'see_desk') {
        // Forget the token everywhere, the address too (0.84.9): a reload then shows check-in, not the desk for good.
        store.del(STORE);
        store.del(`${STORE}:last`);
        if (location.hash.includes('s=')) history.replaceState(null, '', location.pathname);
        token = '';
        last = null;
        desk();
        stamp();
        return;
      }
      const tune = last?.state === 'pending' && st.state === 'seated' ? 'seated' : last?.state === 'seated' && st.state === 'seated' && last.table !== st.table ? 'moved' : '';
      if (tune) chime(tune);
      if (changed || st.state === 'pending') render(st, { focus: changed, moved: tune === 'moved' || (!changed && Boolean(box.querySelector('#moved-line'))) });
    } else if (last?.state === 'pending' && !box.querySelector('.note') && Date.now() - pendingSince >= STILL_MS) render(last, { focus: false });
    stamp();
    schedule(st.pollMs || 4000);
  } catch {
    // Offline or the server is restarting: the last status stays, and the page tries again, slower.
    backoff = Math.min(30000, backoff ? backoff * 2 : 4000);
    if (!last) {
      try {
        const kept = JSON.parse(store.get(`${STORE}:last`) || 'null');
        if (kept?.state) render(kept, { focus: false, at: kept.at });
      } catch {}
    }
    if (last) stamp(true);
    else show('<h1 tabindex="-1">Checking your status…</h1><p>Will update when you reconnect.</p>', { focus: false });
    schedule(backoff);
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearTimeout(timer);
  else poll();
});
addEventListener('online', () => poll());
addEventListener('offline', () => last && stamp(true));

// ----- Verify -----
// Send what the guest typed; a token (checked in) shows their status, anything else the desk's code.
// What a check-in answered: a token (checked in) shows the status; anything else the desk's code,
// with the same words whatever the reason (the server never says why).
function checkedIn(out, again, help = 'A staff member will check you in.') {
  if (out.token) {
    token = out.token;
    store.set(STORE, token);
    history.replaceState(null, '', `${location.pathname}#s=${token}`);
    seq = out.seq;
    render(out);
    chime(out.state === 'seated' ? 'seated' : 'done');
    stamp();
    schedule(out.pollMs || 4000);
  } else {
    show(`<h1 tabindex="-1">Please see the registration desk and show this code: <span class="code">${esc(out.referral || '')}</span></h1><p id="ref-help">${help}</p><button type="button" class="link" id="again">Try again</button>`);
    document.getElementById('again').addEventListener('click', again);
  }
}
const noConnection = (again) => {
  show('<h1 tabindex="-1">No connection</h1><p>Please try again in a moment, or go to the registration desk.</p><button type="button" id="again">Try again</button>');
  document.getElementById('again').addEventListener('click', again);
};
async function sendVerify(body, again, byName = false) {
  try {
    const r = await fetch(`${api}/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store', referrerPolicy: 'no-referrer' });
    // By name, that the staff will look the guest up on the guest list.
    checkedIn(await r.json(), again, byName ? 'We couldn\'t check you in with that name. The registration staff will look you up on the guest list and help you.' : undefined);
  } catch {
    noConnection(again);
  }
}
const busy = () => {
  const go = document.getElementById('go');
  go.disabled = true;
  go.textContent = 'Checking…';
};
const TRAP = '<div class="trap" aria-hidden="true"><label for="website">Leave this empty</label><input id="website" name="website" tabindex="-1" autocomplete="off" /></div>';

// Check-in by name (0.76; guest list only since 0.83.1): the first and last name as on the invitation, nothing else.
function nameForm() {
  const shownAt = Date.now();
  show(`<h1 tabindex="-1">Check in</h1><p id="nf-intro">Type your first and last name as they appear on your invitation (the guest list).</p>
    <form id="vf" novalidate>
      <label for="first">First name</label><input id="first" name="first" required maxlength="80" autocomplete="given-name" autocapitalize="words" spellcheck="false" enterkeyhint="next" aria-describedby="nf-err" />
      <label for="last">Last name</label><input id="last" name="last" required maxlength="80" autocomplete="family-name" autocapitalize="words" spellcheck="false" enterkeyhint="go" aria-describedby="nf-err" />
      <p class="note" id="nf-err" role="alert" hidden></p>
      ${TRAP}<button type="submit" id="go">Check in</button>
    </form>`, { focus: false });
  document.getElementById('first').focus();
  document.getElementById('vf').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    const empty = [f.first, f.last].find((x) => !x.value.trim());
    if (empty) {
      const err = document.getElementById('nf-err');
      err.textContent = `Type your ${empty === f.first ? 'first' : 'last'} name.`;
      err.hidden = false;
      return empty.focus();
    }
    busy();
    // Try again reads the event again: the switch may have changed back to the surname and digits.
    sendVerify({ first: f.first.value, last: f.last.value, website: f.website.value, elapsedMs: Date.now() - shownAt, k: store.get(KEY, sessionStorage) || undefined }, start, true);
  });
}

// ----- Pick your name from the list (0.84, venue QR only) -----
// This phone's id for the guest page's name list, made and signed by the server (POST …/device, once,
// with the presence key) and kept in this browser: the server counts what one phone asks for and
// checks in, and a picked name works only on the phone that saw it.
const DEVICE = `ca-d2:${code}`;
const deviceId = () => {
  const d = store.get(DEVICE) || '';
  return /^[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{22}$/.test(d) ? d : '';
};
// Ask for the phone's id first when it has none, then go on (next); a refusal shows the desk code.
async function withDevice(next) {
  if (deviceId()) return next();
  try {
    const r = await fetch(`${api}/device`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ k: presenceKey() }), cache: 'no-store', referrerPolicy: 'no-referrer' });
    const out = await r.json();
    if (!out.device) return checkedIn(out, () => start(), PICK_HELP);
    store.set(DEVICE, out.device);
    next();
  } catch {
    noConnection(() => start());
  }
}
const presenceKey = () => store.get(KEY, sessionStorage) || '';
const letters = (v) => String(v || '').replace(/[^\p{L}]/gu, '').length;
const PICK_HELP = 'We couldn\'t check you in. A staff member at the desk will help you.';
// Without the presence key (the page was not opened from the reception QR): nothing to type here.
function scanFirst() {
  show('<h1 tabindex="-1">Scan the QR code at the reception to check in.</h1><p>Check-in works on a phone that scanned the QR code at the venue. Or go to the registration desk: a staff member will check you in.</p>');
}
async function pickPost(path, body, again) {
  try {
    const r = await fetch(`${api}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Event-Device': deviceId() }, body: JSON.stringify({ ...body, k: presenceKey() }), cache: 'no-store', referrerPolicy: 'no-referrer' });
    return await r.json();
  } catch {
    noConnection(again);
    return null;
  }
}
// The whole name list (0.84.2): every guest on the list not yet here, "SURNAME, First name".
async function loadNames() {
  try {
    const r = await fetch(`${api}/names?all=1`, { headers: { 'X-Event-Key': presenceKey(), 'X-Event-Device': deviceId() }, cache: 'no-store', referrerPolicy: 'no-referrer' });
    return { ...(await r.json()), loadedAt: Date.now() };
  } catch {
    return null;
  }
}
// A pick value works for 15 to 30 minutes: a list older than this is asked for again before sending.
const LIST_FRESH_MS = 10 * 60000;
// Find your name by typing (0.84.8): any part of the surname or first name, from the first letter;
// case, accents, spaces and hyphens do not matter ("dela cruz", "delacruz"), and each word typed
// narrows the list. The phone filters the list it already has: no request per letter.
const fold = (t) => t.toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '');
// A name's letters as one run (K), where each came from in the label (at) and where words start.
function keyOf(label) {
  const chars = [...label.normalize('NFC')];
  let K = '';
  const at = [];
  const starts = [];
  let prev = false;
  chars.forEach((ch, i) => {
    const f = fold(ch);
    if (f && !prev) starts.push(K.length);
    for (const c of f) { K += c; at.push(i); }
    prev = Boolean(f);
  });
  return { chars, K, at, starts };
}
// Every word typed must start at a word of the name; null when one does not. The letters matched are kept.
function matchOf(k, words) {
  const hit = new Set();
  let first = false;
  for (const [n, w] of words.entries()) {
    const j = k.starts.find((x) => k.K.startsWith(w, x));
    if (j === undefined) return null;
    if (!n && !j) first = true;
    for (let i = j; i < j + w.length; i++) hit.add(k.at[i]);
  }
  return { first, hit };
}
const marked = (k, hit) => k.chars.map((c, i) => (hit.has(i) ? `<b>${esc(c)}</b>` : esc(c))).join('').replace(/<\/b><b>/g, '');
const SHOW = 8;
// shownAt: when the form was first shown (kept on No, go back, so a quick second pick is not "too fast").
function pickForm(typed = '', shownAt = Date.now()) {
  if (!presenceKey()) return scanFirst();
  if (!deviceId()) return withDevice(() => pickForm(typed, shownAt));
  show(`<h1 tabindex="-1">Check in</h1><p id="pk-intro">Type your name, then tap it in the list.</p>
    <label for="pk-q">Your name</label>
    <input id="pk-q" type="search" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="pk-list" aria-describedby="pk-help" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="search" maxlength="80" placeholder="Loading the names…" disabled />
    <p class="hint" id="pk-help" role="status" aria-live="polite"></p>
    <ul class="picks" id="pk-list" role="listbox" aria-label="Names"></ul>
    <div class="or"><span>Not on the list?</span></div>
    <button type="button" class="secondary" id="walkin">I'm a walk-in</button>`, { focus: false });
  const q = document.getElementById('pk-q');
  const help = document.getElementById('pk-help');
  const ul = document.getElementById('pk-list');
  document.getElementById('walkin').addEventListener('click', () => walkinForm());
  let list = null;
  let keys = [];
  let shown = [];
  let active = -1;
  const mark = (i) => {
    active = i;
    [...ul.children].forEach((li, n) => li.setAttribute('aria-selected', String(n === i)));
    if (i < 0) q.removeAttribute('aria-activedescendant');
    else q.setAttribute('aria-activedescendant', `pk-o${i}`);
    ul.children[i]?.scrollIntoView({ block: 'nearest' });
  };
  const choose = (i) => shown[i] && confirmPick(shown[i], shownAt, list.loadedAt, q.value);
  function filter() {
    const words = q.value.normalize('NFC').split(/\s+/).map(fold).filter(Boolean);
    if (!words.length) {
      shown = [];
      ul.innerHTML = '';
      help.textContent = 'Type the first letters of your surname or first name.';
    } else {
      const hits = [];
      keys.forEach((k, i) => {
        const m = matchOf(k, words);
        if (m) hits.push({ i, k, m });
      });
      hits.sort((x, y) => y.m.first - x.m.first);
      shown = hits.slice(0, SHOW).map((h) => list.names[h.i]);
      ul.innerHTML = hits.slice(0, SHOW).map((h, n) => `<li role="option" id="pk-o${n}" aria-selected="false">${marked(h.k, h.m.hit)}</li>`).join('');
      const more = hits.length - shown.length;
      help.textContent = !hits.length ? 'No name matches. Check the spelling, or tap I\'m a walk-in.' : `${hits.length} name${hits.length === 1 ? '' : 's'} found.${more ? ` ${more} more: keep typing.` : ''}`;
    }
    q.setAttribute('aria-expanded', String(shown.length > 0));
    mark(-1);
  }
  (async () => {
    const out = await loadNames();
    if (!out) return noConnection(() => pickForm(typed, shownAt));
    if (out.state !== 'names') return checkedIn(out, () => start(), PICK_HELP);
    list = out;
    if (!out.names.length) {
      q.placeholder = '';
      help.textContent = 'There are no names to choose from. Tap I\'m a walk-in, or go to the registration desk.';
      return;
    }
    keys = out.names.map((x) => keyOf(x.label));
    q.disabled = false;
    q.placeholder = 'e.g. Dela Cruz';
    q.value = typed;
    q.focus();
    filter();
  })();
  q.addEventListener('input', filter);
  q.addEventListener('keydown', (e) => {
    const n = shown.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (n) mark(e.key === 'ArrowDown' ? (active + 1) % n : (active - 1 + n) % n);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(active >= 0 ? active : n === 1 ? 0 : -1);
    } else if (e.key === 'Escape' && q.value) {
      e.preventDefault();
      q.value = '';
      filter();
    }
  });
  ul.addEventListener('click', (e) => {
    const li = e.target.closest('li');
    if (li) choose([...ul.children].indexOf(li));
  });
}
function confirmPick(choice, shownAt, loadedAt, typed = '') {
  show(`<h1 tabindex="-1">Is this you?</h1><p class="chosen" id="pk-chosen">${esc(choice.label)}</p>
    <form id="pf" novalidate>${TRAP}<button type="submit" id="go">Yes, this is me</button></form>
    <button type="button" class="secondary" id="pk-back">No, go back</button>`);
  document.getElementById('pk-back').addEventListener('click', () => pickForm(typed, shownAt));
  document.getElementById('pf').addEventListener('submit', async (e) => {
    e.preventDefault();
    const website = e.target.website.value;
    busy();
    // A list left open a while: the same name from a fresh list (its pick value has a time slot).
    let pick = choice.pick;
    if (Date.now() - loadedAt > LIST_FRESH_MS) {
      const fresh = await loadNames();
      if (!fresh) return noConnection(() => confirmPick(choice, shownAt, loadedAt, typed));
      if (fresh.state !== 'names') return checkedIn(fresh, () => start(), PICK_HELP);
      const same = fresh.names.find((x) => x.label === choice.label);
      if (!same) return pickForm(typed, shownAt);
      pick = same.pick;
    }
    const out = await pickPost('pick', { pick, website, elapsedMs: Date.now() - shownAt }, () => start());
    if (out) checkedIn(out, () => start(), PICK_HELP);
  });
}
// "I'm a walk-in": surname, first name and company, all needed; letters, spaces and . , ' - & ( ) / only.
const PLAIN = /^[\p{L}\p{M}\p{N} .,'’&()/-]+$/u;
function walkinForm(values = {}) {
  if (!presenceKey()) return scanFirst();
  if (!deviceId()) return withDevice(() => walkinForm(values));
  const shownAt = Date.now();
  show(`<h1 tabindex="-1">I'm a walk-in</h1><p id="wk-intro">Type your name and company. You'll be checked in, and we'll choose your table.</p>
    <form id="wf" novalidate>
      <label for="w-surname">Surname</label><input id="w-surname" name="surname" required maxlength="80" autocomplete="family-name" autocapitalize="words" spellcheck="false" enterkeyhint="next" aria-describedby="wk-err" />
      <label for="w-first">First name</label><input id="w-first" name="first" required maxlength="80" autocomplete="given-name" autocapitalize="words" spellcheck="false" enterkeyhint="next" aria-describedby="wk-err" />
      <label for="w-company">Company</label><input id="w-company" name="company" required maxlength="120" autocomplete="organization" autocapitalize="words" spellcheck="false" enterkeyhint="go" aria-describedby="wk-err" />
      <p class="note" id="wk-err" role="alert" hidden></p>
      ${TRAP}<button type="submit" id="go">Check in as a walk-in</button>
    </form>
    <button type="button" class="link" id="wk-back">Back: find my name on the list</button>`, { focus: false });
  const f = document.getElementById('wf');
  for (const k of ['surname', 'first', 'company']) f[k].value = values[k] || '';
  f.surname.focus();
  document.getElementById('wk-back').addEventListener('click', () => pickForm());
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const words = { surname: 'surname', first: 'first name', company: 'company' };
    for (const k of ['surname', 'first', 'company']) {
      const v = f[k].value.trim();
      if (!v || !PLAIN.test(v) || !letters(v)) {
        const err = document.getElementById('wk-err');
        err.textContent = v ? `Use letters for your ${words[k]} (and spaces, . , ' - & ( ) / only).` : `Type your ${words[k]}.`;
        err.hidden = false;
        return f[k].focus();
      }
    }
    const typed = { surname: f.surname.value, first: f.first.value, company: f.company.value };
    busy();
    const out = await pickPost('walkin', { ...typed, website: f.website.value, elapsedMs: Date.now() - shownAt }, () => walkinForm(typed));
    if (!out) return;
    if (out.state === 'pick_instead') {
      show(`<h1 tabindex="-1">Your name is on the guest list.</h1><p id="wk-pick">${esc(out.message)}</p><button type="button" id="pk-find">Find my name</button>`);
      return document.getElementById('pk-find').addEventListener('click', () => pickForm());
    }
    checkedIn(out, () => start(), PICK_HELP);
  });
}

function verifyForm(useEmail = false, surname = '') {
  const shownAt = Date.now();
  // The intro follows the choice, and the surname typed so far is kept when switching (0.78.1).
  const intro = useEmail ? 'Type your surname and your full email address.' : 'Type your surname and the last 4 digits of your mobile number.';
  show(`<h1 tabindex="-1">Check in</h1><p id="vf-intro">${intro}</p>
    <form id="vf" novalidate autocomplete="off">
      <label for="surname">Surname</label><input id="surname" name="surname" required maxlength="80" placeholder="e.g. Dela Cruz" autocapitalize="words" autocomplete="off" spellcheck="false" aria-describedby="vf-err" />
      ${useEmail ? '<label for="email">Your full email address</label><input id="email" name="email" type="email" inputmode="email" required maxlength="254" autocomplete="off" aria-describedby="vf-err" />'
        : '<label for="last4">Last 4 digits of your mobile</label><input id="last4" name="last4" inputmode="numeric" pattern="\\d{4}" maxlength="4" required autocomplete="off" aria-describedby="vf-err" />'}
      <p class="note" id="vf-err" role="alert" hidden></p>
      <button type="button" class="link" id="swap">${useEmail ? 'Use my mobile number instead' : 'Use email instead'}</button>
      ${TRAP}
      <button type="submit" id="go">Check in</button>
    </form>`, { focus: false });
  const sn = document.getElementById('surname');
  sn.value = surname;
  sn.focus();
  document.getElementById('swap').addEventListener('click', () => verifyForm(!useEmail, sn.value));
  document.getElementById('vf').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    // Check what was typed before asking the server, as the name form does (0.78.1): an empty
    // surname or a short number would only send the guest to the desk and count as a failure.
    const fail = (field, message) => {
      const err = document.getElementById('vf-err');
      err.textContent = message;
      err.hidden = false;
      field.focus();
    };
    if (!f.surname.value.trim()) return fail(f.surname, 'Type your surname.');
    if (useEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.value.trim())) return fail(f.email, 'Type your full email address, for example juan@example.com.');
    if (!useEmail && f.last4.value.replace(/\D/g, '').length !== 4) return fail(f.last4, 'Type the last 4 digits of your mobile number.');
    busy();
    const body = { surname: f.surname.value, website: f.website.value, elapsedMs: Date.now() - shownAt, k: store.get(KEY, sessionStorage) || undefined };
    if (useEmail) body.email = f.email.value;
    else body.last4 = f.last4.value.replace(/\D/g, '');
    sendVerify(body, () => start(useEmail));
  });
}

// ----- A personal invitation (#i=…) -----
const fmtWhen = (iso) => new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso));
let inviteTimer = 0;
let inviteWas = ''; // checked in: 'pending' or 't<table>' (for the chime)
async function inviteCall(method, path, body) {
  const r = await fetch(`${api}/${path}`, { method, headers: { 'X-Event-Invite': invite, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store', referrerPolicy: 'no-referrer' });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}
const seatLine = (s) => `Table ${esc(s.table)}`;
function renderInvite(v, { focus = true, changing = false } = {}) {
  clearTimeout(inviteTimer);
  if (v.state !== 'invite') {
    show(`<h1 tabindex="-1">Please contact the organisers and quote this code: <span class="code">${esc(v.referral || '')}</span></h1><p>At the event, show this code at the registration desk.</p>`, { focus });
    return;
  }
  document.getElementById('ev-name').textContent = v.event.name;
  kicker('Your invitation');
  document.title = `${v.event.name}: your invitation`;
  const name = v.guest.name || v.guest.firstName || '';
  const details = v.event.details?.length ? `<ul class="details" id="ev-details">${v.event.details.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : '';
  const notice = { closed: '<p class="note" id="notice">Replies have closed. Please contact the organisers.</p>', door_closed: '<p class="note" id="notice">Check-in opens at the door on the night.</p>', checked_in: '' }[v.notice] || '';
  // At the door, or already in: a chime when the table comes or changes (0.85.4).
  const was = inviteWas;
  inviteWas = v.door.checkedIn ? (v.seat ? `t${v.seat.table}` : 'pending') : '';
  if (inviteWas !== 'pending') cancelAsk = false;
  if (cancelBusy) return;
  if (was && inviteWas.startsWith('t') && was !== inviteWas) chime(was === 'pending' ? 'seated' : 'moved');
  if (v.door.checkedIn) {
    if (v.seat) show(`<h1 tabindex="-1">Welcome${name ? `, ${esc(name)}` : ''}.</h1><p>Your table:</p><span class="big" id="table-no">Table ${esc(v.seat.table)}</span>${was.startsWith('t') && was !== inviteWas ? '<p class="note" id="moved-line">Your table has changed.</p>' : ''}<p class="ok">You're checked in. Show this screen to the usher.</p>`, { focus });
    else {
      show(`<h1 tabindex="-1">You're checked in${name ? `, ${esc(name)}` : ''}.</h1><p>We're choosing your table. This page updates by itself and plays a sound when your table is ready.</p>${cancelBox()}`, { focus });
      wireCancel(() => fetch(`${api}/cancel`, { method: 'POST', headers: { 'X-Event-Invite': invite, 'Content-Type': 'application/json' }, body: '{}', cache: 'no-store', referrerPolicy: 'no-referrer' }), () => renderInvite(v, { focus: false }), (out) => {
        inviteWas = '';
        clearTimeout(inviteTimer);
        if (out?.state === 'seated') chime('seated');
        if (out?.state !== 'cancelled') return inviteStart();
        show('<h1 tabindex="-1">Your check-in is cancelled.</h1><p>You are no longer waiting for a table. Check in again when you are ready, or go to the registration desk.</p><button type="button" id="again">Back to my invitation</button>');
        document.getElementById('again').addEventListener('click', () => inviteStart());
      });
      clearTimeout(inviteTimer);
      inviteTimer = setTimeout(() => inviteCall('GET', 'invite').then((x) => renderInvite(x, { focus: Boolean(x.seat) })).catch(() => {}), v.pollMs || 4000);
    }
    stamp();
    return;
  }
  if (v.door.open) {
    show(`<h1 tabindex="-1">Welcome${name ? `, ${esc(name)}` : ''}.</h1>${v.seat ? `<p>Your table: <strong id="seat-line">${seatLine(v.seat)}</strong></p>` : ''}<p>Tap Check in when you arrive at the door.</p><button type="button" id="checkin">Check in</button>${notice}`, { focus });
    document.getElementById('checkin').addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      e.currentTarget.textContent = 'Checking in…';
      try {
        const x = await inviteCall('POST', 'checkin', {});
        renderInvite(x);
        if (x.door?.checkedIn) chime(x.seat ? 'seated' : 'done');
      } catch {
        show('<h1 tabindex="-1">No connection</h1><p>Please try again in a moment, or go to the registration desk.</p><button type="button" id="again">Try again</button>');
        document.getElementById('again').addEventListener('click', () => inviteStart());
      }
    });
    stamp();
    return;
  }
  // Before the night: the invitation and the answer.
  const head = v.rsvp === 'yes' ? 'Thank you: you are coming.' : v.rsvp === 'no' ? 'Thank you for letting us know.' : `You're invited${name ? `, ${esc(name)}` : ''}.`;
  let status = '';
  if (v.rsvp === 'yes' && v.seat) status = `<p class="ok" id="rsvp-status">Your seat is reserved: <strong id="seat-line">${seatLine(v.seat)}</strong>.${v.emailed ? ' We have emailed it to you.' : ''}</p><p>On the night, show the QR code in your invitation email at the door, or open this page and tap Check in.</p>`;
  else if (v.rsvp === 'yes') status = `<p class="ok" id="rsvp-status">We will email your table.</p><p>On the night, show the QR code in your invitation email at the door, or open this page and tap Check in.</p>`;
  else if (v.rsvp === 'no') status = '<p class="ok" id="rsvp-status">We\'re sorry you can\'t make it.</p>';
  const ask = v.canAnswer && (!v.rsvp || changing);
  const buttons = ask ? `${v.event.rsvpClosesAt ? `<p class="small-print">Please reply by ${esc(fmtWhen(v.event.rsvpClosesAt))}.</p>` : ''}<button type="button" id="rsvp-yes">Yes, I will attend</button><button type="button" class="secondary" id="rsvp-no">No, I can't attend</button>`
    : v.canAnswer ? `<button type="button" class="link" id="rsvp-change">Change my answer</button>` : !v.rsvp ? '<p class="note">Replies are closed. Please contact the organisers.</p>' : '';
  show(`<h1 tabindex="-1">${head}</h1>${!v.rsvp && v.event.intro ? `<div class="ev-intro">${renderRich(v.event.intro, { image: () => null })}</div>` : ''}<p class="ev-title"><strong>${esc(v.event.name)}</strong></p>${details}${status}${notice}${buttons}`, { focus });
  const send = async (answer, b) => {
    b.disabled = true;
    b.textContent = 'Sending…';
    try {
      renderInvite(await inviteCall('POST', 'rsvp', { answer }));
    } catch {
      show('<h1 tabindex="-1">No connection</h1><p>Your answer was not sent. Please try again in a moment.</p><button type="button" id="again">Try again</button>');
      document.getElementById('again').addEventListener('click', () => inviteStart());
    }
  };
  document.getElementById('rsvp-yes')?.addEventListener('click', (e) => send('yes', e.currentTarget));
  document.getElementById('rsvp-no')?.addEventListener('click', (e) => send('no', e.currentTarget));
  document.getElementById('rsvp-change')?.addEventListener('click', () => renderInvite(v, { changing: true }));
  stamp();
}
async function inviteStart() {
  try {
    renderInvite(await inviteCall('GET', 'invite'));
  } catch {
    show('<h1 tabindex="-1">No connection</h1><p>Please try again in a moment.</p><button type="button" id="again">Try again</button>');
    document.getElementById('again').addEventListener('click', () => inviteStart());
  }
}

// ----- Start -----
async function start(useEmail = false) {
  let ev = null;
  try {
    const r = await fetch(api, { cache: 'no-store', referrerPolicy: 'no-referrer' });
    if (r.ok) ev = await r.json();
  } catch {}
  if (ev) {
    document.getElementById('ev-name').textContent = ev.name;
    document.title = `${ev.name}: check-in`;
    if (ev.date) document.getElementById('ev-date').textContent = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${ev.date}T12:00:00+08:00`));
  }
  if (invite) return inviteStart();
  if (token) {
    if (frag.get('s') && !store.get(STORE)) store.set(STORE, token);
    if (!location.hash.includes('s=')) history.replaceState(null, '', `${location.pathname}#s=${token}`);
    return poll();
  }
  if (!ev) return desk();
  if (ev.state === 'open') return ev.checkIn === 'pick' ? pickForm() : ev.checkIn === 'name' ? nameForm() : verifyForm(useEmail === true);
  // Closed: before the doors, when it opens; after (self check-in turned off), the desk.
  if (ev.opensAt && Date.now() < Date.parse(ev.opensAt)) return show(`<h1 tabindex="-1">Registration opens at ${esc(clock(new Date(ev.opensAt)))}.</h1><p>Come back then, or go to the registration desk.</p>`);
  return desk();
}
start();

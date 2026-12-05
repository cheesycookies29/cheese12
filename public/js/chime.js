// A short chime made in the browser (Web Audio, 0.85.4): no sound file to download. Used by the
// guest page (checked in; your table is ready; your table changed) and by the staff screens of
// Corp Comm YEP tool (a guest checked in; a guest moved to another table).
//
// Browsers play sound only after the person has touched the page, so listenForUnlock() starts the
// audio on the first tap or key press (and plays a silent sound then, which iOS needs). Until then
// a chime only vibrates, where the phone can. A phone on silent plays nothing: that is the phone's
// choice. Each chime also sets data-chime="<kind>:<count>" on <html>, for the browser checks.
let ctx = null;
let count = 0;
const Ctor = () => window.AudioContext || window.webkitAudioContext;

export function unlockAudio() {
  const C = Ctor();
  if (!C) return;
  try {
    if (!ctx) ctx = new C();
    if (ctx.state === 'suspended') ctx.resume();
    const s = ctx.createBufferSource();
    s.buffer = ctx.createBuffer(1, 1, 22050);
    s.connect(ctx.destination);
    s.start(0);
  } catch {}
}
export function listenForUnlock() {
  for (const t of ['pointerdown', 'keydown', 'touchend']) addEventListener(t, unlockAudio, { capture: true, passive: true });
}

// [frequency Hz, start s, length s]: rising for good news, a turn for a change.
const TUNES = {
  done: [[784, 0, 0.16], [1047, 0.12, 0.22]],
  arrival: [[880, 0, 0.12], [1175, 0.13, 0.2]],
  seated: [[659, 0, 0.14], [880, 0.15, 0.14], [1319, 0.3, 0.3]],
  moved: [[988, 0, 0.12], [740, 0.14, 0.12], [988, 0.28, 0.24]],
};
const BUZZ = { done: [60], arrival: [120, 60, 120], seated: [150, 80, 150], moved: [120, 80, 120, 80, 120] };

export function chime(kind = 'arrival', { vibrate = true } = {}) {
  count += 1;
  document.documentElement.dataset.chime = `${kind}:${count}`;
  if (vibrate && navigator.vibrate) {
    try {
      navigator.vibrate(BUZZ[kind] || BUZZ.arrival);
    } catch {}
  }
  if (!ctx || ctx.state === 'closed') return false;
  // Just unlocked by this same tap (resume() is not done yet): play once it is.
  if (ctx.state !== 'running') {
    const asked = Date.now();
    ctx.resume().then(() => Date.now() - asked < 1500 && play(kind)).catch(() => {});
    return false;
  }
  play(kind);
  return true;
}
function play(kind) {
  const t0 = ctx.currentTime + 0.02;
  for (const [f, at, len] of TUNES[kind] || TUNES.arrival) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t0 + at);
    g.gain.exponentialRampToValueAtTime(0.3, t0 + at + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
    o.connect(g).connect(ctx.destination);
    o.start(t0 + at);
    o.stop(t0 + at + len + 0.03);
  }
}

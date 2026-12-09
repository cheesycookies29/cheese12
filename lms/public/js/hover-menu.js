// The top bar's drop-downs open on hover with a mouse (as in CORE 0.85.9): Systems, Quick access,
// Chat, Notifications and the menu under your name, in every ATLAS system and on the ATLAS home
// (account/topbar.js, popover). Resting the pointer on the button opens it (after a short pause, so
// passing over does not); leaving the button and the drop-down closes it a moment later (the gap
// between them is crossed without it closing). Opening on hover never moves the keyboard focus.
//
// Touch, pen and the keyboard are as before: a tap, a click, Enter or Space opens and closes it.
// A click on the button while hover has it open, or a click or a key inside the drop-down, keeps it
// open: it then closes as a clicked one does (outside click, Escape, choosing an item).
export const HOVER_OPEN_MS = 140;
export const HOVER_CLOSE_MS = 280;

// A mouse or trackpad that hovers (not a phone or tablet held by touch).
export const canHover = () => typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;

// wrap: holds the button and its drop-down; isOpen(); open() shows it without moving the focus
// (and closes the other drop-downs); close() hides it. Called again for the same wrap (its menu
// drawn anew), it replaces the earlier one, so no listener is left pointing at the old menu.
const live = new WeakMap();
export function hoverMenu(wrap, { btn, pop, isOpen, open, close }) {
  live.get(wrap)?.abort();
  const ctl = new AbortController();
  live.set(wrap, ctl);
  const { signal } = ctl;
  let timer = 0;
  let byHover = false; // open because the pointer rests on it (not clicked, not used)
  const later = (fn, ms) => {
    clearTimeout(timer);
    timer = setTimeout(fn, ms);
  };
  const mouse = (e) => e.pointerType === 'mouse' && canHover();
  wrap.addEventListener('pointerenter', (e) => {
    if (!mouse(e)) return;
    if (isOpen()) return clearTimeout(timer);
    later(() => {
      if (isOpen() || !wrap.isConnected) return;
      open();
      byHover = isOpen();
    }, HOVER_OPEN_MS);
  }, { signal });
  wrap.addEventListener('pointerleave', (e) => {
    if (!mouse(e)) return;
    clearTimeout(timer);
    if (!byHover || !isOpen()) return;
    later(() => {
      if (byHover && isOpen()) close();
      byHover = false;
    }, HOVER_CLOSE_MS);
  }, { signal });
  // A click on the button while hover opened it: the click meant "open", so it stays open (pinned)
  // instead of closing under the pointer.
  btn.addEventListener('click', (e) => {
    clearTimeout(timer);
    if (byHover && isOpen()) {
      e.stopImmediatePropagation();
      e.preventDefault();
      byHover = false;
      return;
    }
    byHover = false;
  }, { capture: true, signal });
  // Used: a click or a key inside keeps it open after the pointer leaves.
  pop.addEventListener('pointerdown', () => (byHover = false), { signal });
  wrap.addEventListener('keydown', () => (byHover = false), { signal });
  signal.addEventListener('abort', () => clearTimeout(timer));
}

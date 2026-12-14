// Clocking in and out from a button (0.80): one function for My Home and the CORE home's Today
// line, so both behave the same. Clocking in asks the device for its location first (geo.js; a
// refusal, a timeout or an insecure connection never stops the clock-in, and the message says it
// was recorded without one); the server keeps the once-a-day rule and its time is the one recorded.
import { api } from './api.js';
import { toast, confirmDialog } from './ui.js';
import { readClockLocation } from './geo.js';
import { clockMessage, clockFailText } from '/shared/home-today.js';

// Clocking out ends the day: once a day, so a mistaken tap could not be undone without HR (0.87, QA
// HU-04). It asks first.
export const CLOCK_OUT_CONFIRM = 'Clock out now? You can clock in only once a day, so if this is a mistake HR has to correct it.';

// Resolves to the server's answer after a clock-in or clock-out, or null when it was refused or
// cancelled (the reason is shown, and the button is usable again, with the focus back on it).
export async function clockFromButton(btn, action) {
  const label = btn.innerHTML;
  if (action === 'out' && !(await confirmDialog(CLOCK_OUT_CONFIRM, { confirmLabel: 'Clock out', danger: false, title: 'Clock out' }))) return null;
  const hadFocus = document.activeElement === btn || document.activeElement === document.body;
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');
  try {
    if (action === 'in') btn.textContent = 'Getting location…';
    const where = action === 'in' ? await readClockLocation() : {};
    // Then waiting for the server, not the location any more (QA HU-7).
    btn.textContent = action === 'in' ? 'Clocking in…' : 'Clocking out…';
    const res = await api.post('/api/me/clock', { action, ...where });
    toast(clockMessage(res.message, where.locationError));
    return res;
  } catch (err) {
    toast(clockFailText(err, action), 'error');
    btn.innerHTML = label;
    btn.disabled = false;
    if (hadFocus && btn.isConnected) btn.focus({ preventScroll: true });
    return null;
  } finally {
    btn.removeAttribute('aria-busy');
  }
}

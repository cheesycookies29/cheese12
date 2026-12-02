// Clocking in and out from a button (0.80): one function for My Home and the CORE home's Today
// line, so both behave the same. Clocking in asks the device for its location first (geo.js; a
// refusal, a timeout or an insecure connection never stops the clock-in, and the message says it
// was recorded without one); the server keeps the once-a-day rule and its time is the one recorded.
import { api } from './api.js';
import { toast } from './ui.js';
import { readClockLocation } from './geo.js';
import { clockMessage } from '/shared/home-today.js';

// Resolves to the server's answer after a clock-in or clock-out, or null when it was refused (the
// reason is shown, and the button is usable again).
export async function clockFromButton(btn, action) {
  const label = btn.innerHTML;
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');
  try {
    if (action === 'in') btn.textContent = 'Getting location…';
    const where = action === 'in' ? await readClockLocation() : {};
    const res = await api.post('/api/me/clock', { action, ...where });
    toast(clockMessage(res.message, where.locationError));
    return res;
  } catch (err) {
    toast(err.message, 'error');
    btn.innerHTML = label;
    btn.disabled = false;
    return null;
  } finally {
    btn.removeAttribute('aria-busy');
  }
}

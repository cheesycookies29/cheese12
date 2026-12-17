// Clocking in and out from a button, shared by the ATLAS home's Today line and People's My day (as Lancaster
// CORE 0.80), so both read the location, show errors and say what happened the same way.
import { api } from '../api.js';
import { toast, confirmDialog, fmtMinutes } from '../ui.js';
import { clockMessage } from '/shared/home-today.js';

// Resolves to { location: { lat, lng, accuracy } } or { locationError }; never rejects, so a missing location
// never stops anyone from clocking in (from the Lancaster ERP's geo.js).
export function readClockLocation() {
  if (!window.isSecureContext) return Promise.resolve({ locationError: 'insecure' });
  if (!navigator.geolocation) return Promise.resolve({ locationError: 'unsupported' });
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ location: { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy } }),
      (err) => resolve({ locationError: { 1: 'denied', 2: 'unavailable', 3: 'timeout' }[err.code] || 'unavailable' }),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    );
  });
}

// action: 'in', 'out', 'lunchOut' or 'lunchIn'. The button is busy while it works; true when it was recorded.
// quiet: the page says what happened itself (My day's result line), so the toast only says a location not read.
export async function clockFromButton(btn, action, { quiet = false } = {}) {
  const label = btn.innerHTML;
  btn.disabled = true;
  try {
    // Clocking in also records where (never blocks: without a location it is recorded without one).
    if (action === 'in') btn.textContent = 'Getting location…';
    const where = action === 'in' ? await readClockLocation() : {};
    const res = await api.post('/api/hris/me/clock', { action, ...where });
    // a refused press's error is answered by this one: it does not stay up beside the new result
    const t = document.getElementById('toast');
    if (t?.classList.contains('error')) t.className = '';
    if (!quiet) toast(clockMessage(res.message, where.locationError));
    else if (where.locationError) toast(clockMessage('', where.locationError).trim());
    return true;
  } catch (err) {
    toast(err.message, 'error');
    btn.innerHTML = label;
    btn.disabled = false;
    btn.focus({ preventScroll: true }); // the press failed: the person is back where they pressed
    return false;
  }
}

// One question, asked the same way on the home and on My day, before clocking out early. endWords: when the work
// day ends ("5:00 PM"); early: minutes left; nextClass: { label, startWords } for a teacher with a class still to come.
// Resolves true to go ahead.
export async function confirmEarlyOut({ endWords, early = 0, nextClass = null }) {
  if (early > 0 && !(await confirmDialog(`Your work day ends at ${endWords}. Clocking out now counts ${fmtMinutes(early)} as undertime, charged to your vacation leave or your pay.`, { title: 'Clock out before the end of your day?', confirmLabel: 'Clock out', cancelLabel: 'Stay clocked in', danger: false }))) return false;
  if (nextClass && !(await confirmDialog(`Your ${nextClass.label || 'next class'} at ${nextClass.startWords} would be missed, and its class time is charged.`, { title: 'Clock out before your classes end?', confirmLabel: 'Clock out', cancelLabel: 'Stay clocked in', danger: false }))) return false;
  return true;
}

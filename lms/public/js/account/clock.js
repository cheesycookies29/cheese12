// Clocking in and out from a button, shared by the ATLAS home's Today line and People's My day (as Lancaster
// CORE 0.80), so both read the location, show errors and say what happened the same way.
import { api } from '../api.js';
import { toast } from '../ui.js';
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
export async function clockFromButton(btn, action) {
  const label = btn.innerHTML;
  btn.disabled = true;
  try {
    // Clocking in also records where (never blocks: without a location it is recorded without one).
    if (action === 'in') btn.textContent = 'Getting location…';
    const where = action === 'in' ? await readClockLocation() : {};
    const res = await api.post('/api/hris/me/clock', { action, ...where });
    toast(clockMessage(res.message, where.locationError));
    return true;
  } catch (err) {
    toast(err.message, 'error');
    btn.innerHTML = label;
    btn.disabled = false;
    return false;
  }
}

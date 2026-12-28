// Passwords (scrypt), sessions and the lock after wrong passwords, on the pattern of ATLAS.
import { randomBytes, scrypt, timingSafeEqual, createHmac } from 'node:crypto';
import { promisify } from 'node:util';
import { HttpError } from './util.js';

const run = promisify(scrypt);
let cost = 2 ** 15;
export const setPasswordCost = (n) => { cost = n; };
const opts = (N) => ({ N, r: 8, p: 1, maxmem: 160 * 8 * N + 32 * 1024 * 1024 });

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  return `s2$${cost}$${salt}$${(await run(String(password), salt, 64, opts(cost))).toString('hex')}`;
}
// Also does the work for an unknown account, so the time taken gives nothing away.
export async function verifyPassword(password, stored) {
  const [, N, salt, hash] = (stored || `s2$${cost}$x$${'0'.repeat(128)}`).split('$');
  const got = await run(String(password), salt, 64, opts(Number(N)));
  return timingSafeEqual(got, Buffer.from(hash, 'hex')) && Boolean(stored);
}

export const COOKIE = 'ltdc_eboss_sid';
const IDLE = 8 * 3600e3;
const LONGEST = 12 * 3600e3;
export function createSessions(now = Date.now) {
  const map = new Map();
  setInterval(() => { for (const [k, s] of map) if (s.expires < now()) map.delete(k); }, 600e3).unref();
  return {
    create(userId) { const t = randomBytes(32).toString('hex'); map.set(t, { userId, at: now(), expires: now() + IDLE }); return t; },
    get(t) {
      const s = map.get(t);
      if (!s) return null;
      if (s.expires < now() || now() - s.at > LONGEST) { map.delete(t); return null; }
      s.expires = now() + IDLE;
      return s;
    },
    destroy: (t) => map.delete(t),
    destroyForUser(id) { for (const [t, s] of map) if (s.userId === id) map.delete(t); },
    clear: () => map.clear(),
  };
}
export const cookie = (name, value, { secure = false, maxAge = LONGEST / 1000 } = {}) => `${name}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${value ? maxAge : 0}${secure ? '; Secure' : ''}`;
export const parseCookies = (h = '') => Object.fromEntries(h.split(';').map((p) => p.trim().split('=')).filter(([k, v]) => k && v));

// Five wrong passwords in a row lock the account name for five minutes.
export function createLock(now = Date.now, max = 5, ms = 300e3) {
  const tries = new Map();
  return {
    check(key) { const t = tries.get(key); if (t?.until > now()) throw new HttpError(429, `Too many wrong passwords. Try again in ${Math.ceil((t.until - now()) / 60e3)} minutes.`); },
    fail(key) { const t = tries.get(key) || { n: 0 }; t.n += 1; if (t.n >= max) { t.until = now() + ms; t.n = 0; } if (tries.size > 20000) tries.clear(); tries.set(key, t); },
    reset: (key) => tries.delete(key),
  };
}

// The gate in front of a prototype that is online: a shared code, kept in the browser as an HMAC.
export const gateToken = (code) => createHmac('sha256', code).update('eboss-gate').digest('hex');
export const sameText = (a, b) => { const x = createHmac('sha256', 'cmp').update(String(a)).digest(); const y = createHmac('sha256', 'cmp').update(String(b)).digest(); return timingSafeEqual(x, y); };

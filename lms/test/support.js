// Test helpers: an API on an in-memory database, and clients that keep their own cookies.
import { createApi } from '../server/api.js';
import { memoryDb } from '../server/db.js';
import { setPasswordCost } from '../server/auth.js';
import { FileReply } from '../server/tools-pdf.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after } from 'node:test';

// Tests make many accounts: hash passwords at a low cost (the server itself uses 2^17).
setPasswordCost(10);

export const TODAY = '2026-08-10';

// A temporary folder for a test that needs real files. Every one is removed when the test file is done,
// also when the test failed halfway (so a failing run leaves nothing behind in the system's temp folder).
const tempDirs = [];
after(() => {
  for (const d of tempDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
export function tempDir(prefix = 'atlas-test-') {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(d);
  return d;
}

// clock: () => Date, to move time (e.g. clock in, then out); otherwise 10:00 on `today`.
// options: more createApi options (e.g. ssoSecret, ssoFetch for single sign-on tests).
// db: the database (in memory unless given; give one with `dir` to test files kept beside the data).
export function setup({ today = TODAY, clock = null, options = {}, db = memoryDb() } = {}) {
  // With the data in memory, the server would make its file folders in the system's temp folder and nobody
  // would remove them: they go into one folder of this test file instead, removed when it is done.
  const filesIn = db.dir ? null : tempDir('atlas-test-files-');
  const dirs = filesIn ? Object.fromEntries(['documents', 'forms', 'applicantFiles', 'chatFiles', 'financeFiles'].map((k) => [`${k}Dir`, path.join(filesIn, k)])) : {};
  const api = createApi(db, { clock: clock || (() => new Date(`${today}T10:00:00`)), ...dirs, ...options });
  // ip: the network address the client comes from (none given: the same unknown one for every client).
  const client = ({ ip = null } = {}) => {
    const jar = {};
    const call = async (method, path, body = {}) => {
      const cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
      const res = await api({ method, headers: { cookie }, ...(ip ? { socket: { remoteAddress: ip } } : {}) }, new URL(`http://localhost${path}`), body);
      const { data, headers } = res;
      res.release?.(); // a download's place among those running at once: the answer is "sent" (as server.js does when it closes)
      for (const set of [headers['Set-Cookie'] || []].flat()) {
        const [pair] = set.split(';');
        const [k, v] = pair.split('=');
        if (v) jar[k] = v;
        else delete jar[k];
      }
      // A JSON file sent from disk (the backup download): read, as the browser would, and the file deleted.
      if (res.raw instanceof FileReply && res.type === 'application/json') {
        const parsed = JSON.parse(res.raw.read());
        if (res.raw.remove) fs.rmSync(res.raw.path, { force: true });
        return parsed;
      }
      return res.raw != null ? res : data; // a page or redirect: the whole response (status, headers, raw)
    };
    return {
      get: (p) => call('GET', p),
      post: (p, b) => call('POST', p, b),
      put: (p, b) => call('PUT', p, b),
      del: (p) => call('DELETE', p),
    };
  };
  return { db, api, client };
}

// An admin, a registrar-free catalog: one term with enrollment open around TODAY,
// courses PROG1 → PROG2 (prerequisite), MATH, ART (2 units), and two teachers.
export async function seed(env) {
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: 'password123' });
  const term = await admin.post('/api/admin/terms', {
    name: 'First Semester', startDate: '2026-08-15', endDate: '2026-12-15', enrollStart: '2026-08-01', enrollEnd: '2026-08-20', dropDeadline: '2026-08-31',
  });
  const past = await admin.post('/api/admin/terms', {
    name: 'Summer', startDate: '2026-05-01', endDate: '2026-06-30', enrollStart: '2026-04-01', enrollEnd: '2026-04-20',
  });
  await admin.put('/api/admin/settings', { currentTermId: term.id });
  // Every course is offered to one program, which every student is in (students ask only for
  // subjects of their program: Settings → Enrollment).
  const program = await admin.post('/api/admin/programs', { code: 'GEN', name: 'General Program' });
  const programIds = [program.id];
  const prog1 = await admin.post('/api/admin/courses', { code: 'prog1', title: 'Programming 1', units: 3, programIds });
  const prog2 = await admin.post('/api/admin/courses', { code: 'PROG2', title: 'Programming 2', units: 3, prerequisites: [prog1.id], programIds });
  const math = await admin.post('/api/admin/courses', { code: 'MATH', title: 'Mathematics', units: 3, programIds });
  const art = await admin.post('/api/admin/courses', { code: 'ART', title: 'Art', units: 2, programIds });
  const mk = (role, username, extra = {}) => admin.post('/api/admin/users', { role, username, name: username, password: 'password123', mustChangePassword: false, ...extra });
  const t1 = await mk('teacher', 'teach1');
  const t2 = await mk('teacher', 'teach2');
  const s1 = await mk('student', 'stud1', { programId: program.id });
  const s2 = await mk('student', 'stud2', { programId: program.id });
  const s3 = await mk('student', 'stud3', { programId: program.id });
  const sec = (course, name, teacher, meetings, capacity = 30, extra = {}) =>
    admin.post('/api/admin/sections', { courseId: course.id, termId: term.id, name, teacherId: teacher?.id, meetings, capacity, ...extra });
  const MW9 = [{ day: 1, start: '09:00', end: '10:30' }, { day: 3, start: '09:00', end: '10:30' }];
  const sections = {
    prog1: await sec(prog1, 'A', t1, MW9, 2),
    prog2: await sec(prog2, 'A', t1, [{ day: 2, start: '09:00', end: '10:30' }]),
    math: await sec(math, 'A', t2, [{ day: 1, start: '10:00', end: '11:00' }]), // clashes with prog1 A
    art: await sec(art, 'A', t2, [{ day: 5, start: '13:00', end: '15:00' }], 30, { enrollmentKey: 'PAINT' }),
    pastProg1: await admin.post('/api/admin/sections', { courseId: prog1.id, termId: past.id, name: 'S', teacherId: t2.id, capacity: 30, meetings: [] }),
  };
  const login = async (username) => {
    const c = env.client();
    await c.post('/api/auth/login', { username, password: 'password123' });
    return c;
  };
  return { admin, term, past, program, courses: { prog1, prog2, math, art }, teachers: { t1, t2 }, students: { s1, s2, s3 }, sections, login };
}

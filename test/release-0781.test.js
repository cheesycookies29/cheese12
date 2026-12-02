// The pre-freeze fixes of 0.78.1 (council review of the 0.78 UI/UX QA): what an employee's payslip
// read sends, print pages, the deep red under white text, how long errors stay, the attendance
// dialog's employee and the guest check-in form's own checks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../server/db.js';
import { createApi } from '../server/api.js';
import { contrast } from '../shared/brand.js';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const css = read('public/css/styles.css');

test('an employee reading their payslip gets only what the payslip shows, not the run\'s totals or who voided it', async () => {
  const db = openDb(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'core-0781-')), 'db.json'));
  const handle = createApi(db);
  const client = () => {
    let cookie = '';
    return async (method, url, body = {}) => {
      const res = await handle({ method, headers: { cookie } }, new URL(url, 'http://localhost'), body);
      if (res.headers['Set-Cookie']) cookie = res.headers['Set-Cookie'].split(';')[0];
      assert.ok(!(res.status >= 400), `${method} ${url}: ${res.status} ${JSON.stringify(res.data)}`);
      return res.data;
    };
  };
  const admin = client();
  await admin('POST', '/api/auth/setup', { name: 'Ada Admin', username: 'admin', password: 'secret123' });
  const emp = await admin('POST', '/api/employees', { employeeNo: 'E-1', firstName: 'Ana', lastName: 'Reyes', hireDate: '2024-01-01', payType: 'monthly', rate: 30000, gender: 'Female', email: 'ana@company.com' });
  await admin('POST', '/api/employees', { employeeNo: 'E-2', firstName: 'Ben', lastName: 'Cruz', hireDate: '2024-01-01', payType: 'monthly', rate: 45000, gender: 'Male', email: 'ben@company.com' });
  await admin('POST', '/api/users', { name: 'Ana Reyes', username: 'ana', role: 'employee', employeeId: emp.id, password: 'secret123', mustChangePassword: false });
  const run = await admin('POST', '/api/payroll-runs', { periodStart: '2026-11-01', periodEnd: '2026-11-15', payDate: '2026-11-20' });
  await admin('POST', `/api/payroll-runs/${run.id}/finalize`);
  const ana = client();
  await ana('POST', '/api/auth/login', { username: 'ana', password: 'secret123' });
  const mine = await ana('GET', `/api/me/payslips/${run.id}`);
  assert.deepEqual(Object.keys(mine.run).sort(), ['id', 'payDate', 'payFrequency', 'periodEnd', 'periodStart', 'status']);
  assert.equal(mine.payslip.employeeId, emp.id);
  assert.doesNotMatch(JSON.stringify(mine), /Ben|E-2|45000|45,000/, 'nothing about another employee');
});

test('only one print page rule applies to every page; the project report has its own (payslips were clipped)', () => {
  const unnamed = [...css.matchAll(/@page\s*\{/g)];
  assert.equal(unnamed.length, 1, 'one unnamed @page');
  assert.match(css, /@page pmreport \{/);
  assert.match(css, /body\.pm-printing \.pm-report \{ page: pmreport; \}/);
});

test('white text sits on a deep red in both themes: buttons, error messages and the count badge', () => {
  const fills = [...css.matchAll(/--danger-fill:\s*(#[0-9a-f]{6})/gi)].map((m) => m[1]);
  assert.ok(fills.length >= 2, 'defined for light and dark');
  for (const f of fills) assert.ok(contrast('#ffffff', f) >= 4.5, `white on ${f}`);
  assert.match(css, /\.btn\.danger \{ background: var\(--danger-fill\)/);
  assert.match(css, /#toast\.error \{ background: var\(--danger-fill\)/);
  assert.match(css, /\.notif-count \{[^}]*background: var\(--danger-fill\)/);
  assert.doesNotMatch(css, /background: var\(--danger\);[^}]*color: #fff/, 'no white text on the light dark-mode red');
});

test('an error message stays on screen long enough to read', () => {
  assert.match(read('public/js/ui.js'), /type === 'error' \? 8000 : 3500/);
});

test('a new attendance record goes to the employee chosen in the dialog', () => {
  assert.match(read('public/js/views/time.js'), /employeeId: entry\.id \? entry\.employeeId : fd\.get\('employeeId'\)/);
});

test('the guest check-in form checks the surname and the 4 digits (or the email) before asking the server', () => {
  const ev = read('public/js/event.js');
  const form = ev.slice(ev.indexOf('function verifyForm('), ev.indexOf('// ----- A personal invitation'));
  assert.match(form, /Type your surname\./);
  assert.match(form, /Type the last 4 digits of your mobile number\./);
  assert.match(form, /Type your full email address/);
  assert.match(form, /verifyForm\(!useEmail, sn\.value\)/, 'switching keeps the surname');
  assert.ok(form.indexOf("return fail(") < form.indexOf('busy();'), 'checked before sending');
});

test('Chat on a phone: the conversation list may not grow past the screen (0.80.1)', () => {
  const phone = css.slice(css.indexOf('.chat-page { grid-template-columns: minmax(0, 1fr); }') - 400, css.indexOf('.chat-page { grid-template-columns: minmax(0, 1fr); }') + 200);
  assert.match(phone, /@media \(max-width: 760px\)/);
  assert.match(phone, /\.chat-side, \.chat-main \{ min-width: 0; \}/);
  assert.doesNotMatch(css, /\.chat-page \{ grid-template-columns: 1fr; \}/);
});

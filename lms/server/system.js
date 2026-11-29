// System → Users & Access and System → Audit log, as in CORE ERP (the repository root's
// public/js/views/users.js and audit.js): administrators see them in the sidebar of whichever
// ATLAS system they have open (shared from public/js/system/).
//   - Users & Access: every account in every system, one list; make staff accounts, change an
//     account's type, campuses, linked employee, own access or status, reset its password, end its
//     sessions, unlock it, unlink it from Keycloak, delete it when it has no records; and the
//     account types with what each may do.
//   - Audit log: server/audit.js, with the Settings history, Finance's and Academic's logs.
// Administrators only (role 'admin'), whatever Roles & permissions gives other account types.
import { randomUUID } from 'node:crypto';
import { HttpError } from './util.js';
import { ROLES, roleLabel, permissionsOf, permissionsOfUser, ADMIN_ONLY_PERMISSIONS, NON_STAFF_ROLES } from '../shared/roles.js';
import { PERMISSION_GROUPS, grantable } from './config.js';
import { MODULES, MODULE_ROLES, moduleOn } from '../shared/modules.js';
import { SYSTEMS, systemName } from '../shared/systems.js';
import { publicUser, hashPasswordAsync, validatePassword } from './auth.js';
import { t } from './validate.js';
import { validateUserFields } from './admin.js';
import { campusName } from './campus.js';
import { twoFactorRequired } from '../shared/two-factor.js';
import { hasTwoFactor } from './two-factor.js';
import { forgetUser } from './notifications.js';
import { ownPageLink } from '../shared/notifications.js';
import { combinedTrail, filterTrail, trailCsv, sideLabel, SYSTEM_LABELS, KIND_LABELS, SOURCE_LABELS } from './audit.js';

const fail = (msg, status = 400) => {
  throw new HttpError(status, msg);
};
const DAY = 24 * 3600 * 1000;
// Account types made here: everyone but students and parents (the registrar makes those, in the Admin panel).
export const STAFF_ROLES = Object.keys(ROLES).filter((r) => !NON_STAFF_ROLES.includes(r));

export function registerSystemRoutes(route, ctx, { sides, throttle }) {
  const { db } = ctx;
  const data = () => db.data;
  const save = () => db.save();
  const only = (user) => {
    if (user?.role !== 'admin') fail('Users & Access is for administrators.', 403);
  };
  // Every route here: administrators only, and its own entry in the audit trail.
  // opts: more route options, e.g. { body: { … } } (the fields it accepts; server/validate.js).
  const sys = (method, pattern, handler, opts = {}) => route(method, pattern, 'admin', (a) => {
    only(a.user);
    return handler(a);
  }, { audit: false, ...opts });
  // The account fields validateUserFields (server/admin.js) reads.
  const ACCOUNT_FIELDS = {
    name: t.str(200), username: t.str(200), email: t.str(320), phone: t.str(60), role: t.str(40), studentNo: t.str(60),
    programId: t.str(100), yearLevel: t.int(0, 12), department: t.str(200), employeeNo: t.str(60),
  };
  const log = (a, e) => ctx.audit({ system: 'system', actor: a.user, ip: a.ip, agent: a.agent, ...e });
  const trail = () => ctx.auditLog.entries();
  const everything = () => combinedTrail(data(), trail());
  const permLabel = () => Object.fromEntries(PERMISSION_GROUPS.flatMap((g) => g.permissions));
  const describeAccess = (acc) => [...(acc.add || []).map((p) => `+ ${permLabel()[p] || p}`), ...(acc.remove || []).map((p) => `− ${permLabel()[p] || p}`)].join('; ');
  const found = (id) => data().users.find((u) => u.id === id) || fail('Account not found.', 404);
  const activeAdmins = () => data().users.filter((u) => u.role === 'admin' && u.status === 'active');

  // ----- Sessions and locks, as Control shows them -----
  const allSessions = () => Object.entries(sides).flatMap(([side, s]) => s.list().map((x) => ({ ...x, side })));
  const sessionsOf = (userId) => allSessions().filter((s) => s.userId === userId);
  // Throttle keys: "user:username" (locked everywhere) or "user:username@address" (locked on that
  // address), whichever sign-in page was used (server/api.js). Earlier versions kept one per side.
  const parseLock = ({ key, until }) => {
    const m = key.match(/^(user|portal|admin|hris):([^@]*)(?:@(.*))?$/);
    if (!m) return null;
    const account = data().users.find((u) => u.username === m[2]);
    const side = m[1] === 'user' ? ROLES[account?.role]?.side || 'portal' : m[1];
    return { key, side, username: m[2], ip: m[3] ?? null, until: new Date(until).toISOString(), accountId: account?.id || null, name: account?.name || '' };
  };
  const locks = () => throttle.locked().map(parseLock).filter(Boolean);
  const unlockUsername = (username) => {
    let n = 0;
    for (const prefix of ['user', ...Object.keys(sides)]) {
      for (const l of throttle.locked()) if (l.key === `${prefix}:${username}` || l.key.startsWith(`${prefix}:${username}@`)) (throttle.reset(l.key), n++);
      throttle.reset(`${prefix}:${username}`);
    }
    return n;
  };

  // The systems an account can open from the ATLAS home page (shared/systems.js; hidden ones and
  // ones only coming soon do not count).
  const systemsFor = (role) => SYSTEMS.filter((s) => s.audience.includes(role)).map((s) => {
    const cfg = s.builtIn ? { status: 'live' } : data().settings.systems[s.id] || { status: 'soon' };
    return { id: s.id, name: systemName(s, data().settings.branding), product: s.product, status: cfg.status };
  }).filter((s) => s.status !== 'hidden');

  const campusesOf = (u) => (u.role === 'admin' ? ['All campuses'] : (u.campusIds || []).map((id) => campusName(data(), id)).filter(Boolean));
  const row = (u, sessions, lockedNames) => ({
    id: u.id, name: u.name, username: u.username, email: u.email || '', role: u.role, roleLabel: roleLabel(u.role), side: ROLES[u.role]?.side || '',
    title: u.title || '', avatar: u.avatar?.at || null,
    status: u.status, campuses: campusesOf(u), lastLoginAt: u.lastLoginAt || null, createdAt: u.createdAt || null,
    sso: Boolean(u.ssoSubject), mustChangePassword: Boolean(u.mustChangePassword), sessions: sessions.get(u.id) || 0, locked: lockedNames.has(u.username),
    studentNo: u.studentNo || '', employeeId: u.employeeId || null, demo: Boolean(u.demo), staff: STAFF_ROLES.includes(u.role),
    employee: (() => {
      const e = u.employeeId ? (data().employees || []).find((x) => x.id === u.employeeId) : null;
      return e ? { id: e.id, name: e.name || [e.firstName, e.lastName].filter(Boolean).join(' ') } : null;
    })(),
    ownAccess: (u.access?.add?.length || 0) + (u.access?.remove?.length || 0),
    // 2-step verification: on, and whether the school requires it of this account (never the secret).
    twoFactor: hasTwoFactor(u), twoFactorRequired: twoFactorRequired(data().settings.security, u), twoFactorPending: Boolean(u.twoFactorPending),
  });


  // ----- Accounts -----
  sys('GET', '/api/system/users', ({ query }) => {
    const q = String(query.q || '').trim().toLowerCase();
    const now = Date.now();
    const sessions = new Map();
    for (const s of allSessions()) sessions.set(s.userId, (sessions.get(s.userId) || 0) + 1);
    const lockedNames = new Set(locks().map((l) => l.username));
    let list = data().users.filter((u) => (!query.role || (query.role === 'staff' ? STAFF_ROLES.includes(u.role) : u.role === query.role))
      && (!query.status || u.status === query.status)
      && (!query.campusId || u.role === 'admin' || (u.campusIds || []).includes(query.campusId))
      && (!q || `${u.name} ${u.username} ${u.email || ''} ${u.studentNo || ''}`.toLowerCase().includes(q))
      && (query.signin !== 'never' || !u.lastLoginAt)
      && (query.signin !== 'stale' || (u.status === 'active' && STAFF_ROLES.includes(u.role) && u.role !== 'admin' && (!u.lastLoginAt || now - Date.parse(u.lastLoginAt) > 90 * DAY)))
      && (query.signin !== 'online' || sessions.has(u.id))
      && (query.flag !== 'locked' || lockedNames.has(u.username))
      && (query.flag !== 'no-2fa' || !hasTwoFactor(u))
      && (query.flag !== 'sso' || u.ssoSubject)
      && (query.flag !== 'must-change' || u.mustChangePassword)
      && (query.flag !== 'own-access' || u.access?.add?.length || u.access?.remove?.length));
    const sorts = {
      name: (a, b) => a.name.localeCompare(b.name),
      recent: (a, b) => String(b.lastLoginAt || '').localeCompare(String(a.lastLoginAt || '')),
      role: (a, b) => roleLabel(a.role).localeCompare(roleLabel(b.role)) || a.name.localeCompare(b.name),
      created: (a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
    };
    // As in CORE: by account type (administrators first), then name.
    const order = Object.keys(ROLES);
    sorts.type = (a, b) => order.indexOf(a.role) - order.indexOf(b.role) || a.name.localeCompare(b.name);
    list = list.sort(sorts[query.sort] || sorts.type);
    const size = 50;
    const pages = Math.max(1, Math.ceil(list.length / size));
    const page = Math.min(pages, Math.max(1, Number(query.page) || 1));
    return {
      total: list.length, page, pages,
      users: list.slice((page - 1) * size, page * size).map((u) => row(u, sessions, lockedNames)),
      roles: Object.keys(ROLES).map((r) => ({ id: r, label: roleLabel(r), staff: STAFF_ROLES.includes(r) })),
      campuses: data().campuses.map((c) => ({ id: c.id, name: c.name })),
    };
  });

  // One account's own access (after CORE's per-user grants): the permissions groups its account type
  // may be given, each permission with whether the type has it and whether this account has it now.
  const accessGroups = (u) => (u.role === 'admin' || !STAFF_ROLES.includes(u.role) ? [] : PERMISSION_GROUPS.filter((g) => g.roles.includes(u.role)).map((g) => ({
    id: g.id, label: g.label,
    permissions: g.permissions.map(([id, label]) => ({ id, label, byType: permissionsOf(u.role).includes(id), now: permissionsOfUser(u).includes(id), adminOnly: ADMIN_ONLY_PERMISSIONS.includes(id) })),
  })));
  const employeeName = (e) => e.name || [e.firstName, e.lastName].filter(Boolean).join(' ');
  // Employee records a staff account can be linked to: not linked to another account (as in CORE).
  const linkableEmployees = (u) => (data().employees || [])
    .filter((e) => !data().users.some((x) => x.employeeId === e.id && x.id !== u.id))
    .map((e) => ({ id: e.id, name: employeeName(e), no: e.employeeNo || '' }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const detail = (u) => {
    const sessions = new Map([[u.id, sessionsOf(u.id).length]]);
    const lockedNames = new Set(locks().map((l) => l.username));
    const emp = u.employeeId ? data().employees?.find((e) => e.id === u.employeeId) : null;
    return {
      ...row(u, sessions, lockedNames),
      campusIds: u.campusIds || [],
      allCampuses: data().campuses.map((c) => ({ id: c.id, name: c.name })),
      updatedAt: u.updatedAt || null,
      ssoName: u.ssoSubject ? u.ssoName || '' : '',
      ssoLinkedAt: u.ssoSubject ? u.ssoLinkedAt || null : null,
      employee: emp ? { id: emp.id, name: employeeName(emp), no: emp.employeeNo || '' } : null,
      permissions: permissionsOfUser(u),
      ownAccess: { add: u.access?.add || [], remove: u.access?.remove || [] },
      accessGroups: accessGroups(u),
      employees: STAFF_ROLES.includes(u.role) ? linkableEmployees(u) : [],
      systems: systemsFor(u.role),
      modules: MODULE_ROLES.includes(u.role) ? MODULES.filter((m) => moduleOn(data().modules, m.id, u.role)).map((m) => m.label) : null,
      sessionList: sessionsOf(u.id).sort((a, b) => b.lastSeen - a.lastSeen).map((s) => ({ ...s, sideLabel: sideLabel(s.side), createdAt: new Date(s.createdAt).toISOString(), lastSeen: new Date(s.lastSeen).toISOString() })),
      locks: locks().filter((l) => l.username === u.username),
      trail: filterTrail(everything(), { userId: u.id }).slice(0, 40),
      canChangeRole: STAFF_ROLES.includes(u.role),
      assignableRoles: STAFF_ROLES.includes(u.role) ? STAFF_ROLES.map((r) => ({ id: r, label: roleLabel(r) })) : [],
      links: {
        guardianLinks: data().guardianLinks.filter((l) => l.guardianId === u.id || l.studentId === u.id).length,
        sections: data().sections.filter((s) => s.teacherId === u.id && s.status !== 'cancelled').length,
      },
    };
  };
  sys('GET', '/api/system/users/:id', ({ params }) => detail(found(params.id)));

  const campusList = (role, requested) => {
    if (role === 'admin') return [];
    const ids = [...new Set((Array.isArray(requested) ? requested : requested ? [requested] : []).filter(Boolean))];
    for (const id of ids) if (!data().campuses.some((c) => c.id === id)) fail('Campus not found.');
    if (!ids.length) fail('Pick at least one campus.');
    return ids;
  };

  // A staff account: any account type but student and parent.
  sys('POST', '/api/system/users', async (a) => {
    const { body } = a;
    if (body.role === 'applicant') fail('Job applicants sign up themselves, from Job openings on the home page.');
    if (!STAFF_ROLES.includes(body.role)) fail('Make students and parents in the Admin panel (Students, Parents & guardians).');
    validateUserFields(body, data());
    validatePassword(body.password, data().settings.security);
    const passwordHash = await hashPasswordAsync(body.password);
    // Checked again after the (slow) hash, then saved without pausing: a username taken meanwhile is refused.
    const fields = validateUserFields(body, data());
    fields.campusIds = campusList(fields.role, body.campusIds);
    const u = {
      id: randomUUID(), ...fields, status: 'active',
      mustChangePassword: Boolean(data().settings.security?.forcePasswordChange) || body.mustChangePassword !== false,
      passwordHash, createdAt: new Date().toISOString(),
    };
    data().users.push(u);
    log(a, { kind: 'account', action: `Made a ${roleLabel(u.role)} account`, target: u, changes: [['name', u.name], ['username', u.username], ['email', u.email], ['account type', roleLabel(u.role)], ['campuses', campusesOf(u).join(', ')]].filter(([, v]) => v).map(([field, to]) => ({ field, from: '', to })) });
    save();
    return publicUser(u);
  }, { body: { ...ACCOUNT_FIELDS, campusIds: t.arr(t.str(100), 50), mustChangePassword: t.bool(), password: t.str(1000) } });

  sys('PUT', '/api/system/users/:id', (a) => {
    const { body, user } = a;
    const u = found(a.params.id);
    // What changed, field by field, before and after (as CORE's audit log keeps it).
    const changes = [];
    const changed = (field, from, to) => changes.push({ field, from: String(from ?? ''), to: String(to ?? '') });
    // Name, username and email: the same checks as everywhere.
    if (['name', 'username', 'email'].some((k) => k in body)) {
      const f = validateUserFields({ name: u.name, username: u.username, email: u.email, ...u, ...Object.fromEntries(['name', 'username', 'email'].filter((k) => k in body).map((k) => [k, body[k]])) }, data(), u);
      for (const k of ['name', 'username', 'email']) if (f[k] !== (u[k] || '')) (changed(k, u[k], f[k]), (u[k] = f[k]));
    }
    let signOut = false;
    if ('role' in body && body.role !== u.role) {
      if (!STAFF_ROLES.includes(u.role) || !STAFF_ROLES.includes(body.role)) fail('Students and parents keep their account type. Make a new account instead.');
      if (u.id === user.id) fail('You cannot change your own account type.');
      if (u.role === 'admin' && u.status === 'active' && activeAdmins().length <= 1) fail('Keep at least one active administrator.');
      if (u.role === 'teacher' && data().sections.some((s) => s.teacherId === u.id && s.status !== 'cancelled')) fail('This teacher has sections. Give them to another teacher first (Admin panel → Sections).');
      changed('account type', roleLabel(u.role), roleLabel(body.role));
      if (body.role === 'admin') u.campusIds = [];
      else if (u.role === 'admin') u.campusIds = campusList(body.role, body.campusIds || data().campuses.slice(0, 1).map((c) => c.id));
      u.role = body.role;
      // Its own access belonged to the old account type.
      if (u.access) (changed('own access', describeAccess(u.access), 'none (follows the new account type)'), delete u.access);
      signOut = true; // the account now signs in to another side, with other permissions
    }
    if ('campusIds' in body && u.role !== 'admin' && STAFF_ROLES.includes(u.role)) {
      const ids = campusList(u.role, body.campusIds);
      if (ids.join() !== (u.campusIds || []).join()) (changed('campuses', campusesOf(u).join(', '), ids.map((id) => campusName(data(), id)).join(', ')), (u.campusIds = ids));
    }
    if ('employeeId' in body && STAFF_ROLES.includes(u.role) && (body.employeeId || null) !== (u.employeeId || null)) {
      const emp = body.employeeId ? (data().employees || []).find((e) => e.id === body.employeeId) || fail('Employee record not found.') : null;
      const other = emp && data().users.find((x) => x.employeeId === emp.id && x.id !== u.id);
      if (other) fail(`That employee is already linked to the account "${other.username}".`);
      const was = u.employeeId ? (data().employees || []).find((e) => e.id === u.employeeId) : null;
      changed('employee record', was ? employeeName(was) : '', emp ? employeeName(emp) : '');
      if (emp) u.employeeId = emp.id;
      else delete u.employeeId;
    }
    if ('status' in body && body.status !== u.status) {
      if (!['active', 'disabled'].includes(body.status) || ['pending', 'rejected'].includes(u.status)) fail('Applicants are admitted or turned down by the registrar.');
      if (u.id === user.id && body.status === 'disabled') fail('You cannot disable your own account.');
      if (u.role === 'admin' && body.status === 'disabled' && activeAdmins().length <= 1) fail('Keep at least one active administrator.');
      changed('status', u.status, body.status);
      u.status = body.status;
      if (u.status === 'disabled') signOut = true;
    }
    if (!changes.length) return detail(u);
    u.updatedAt = new Date().toISOString();
    if (signOut) ctx.signOutEverywhere(u.id);
    log(a, { kind: 'account', action: 'Changed an account', target: u, changes });
    save();
    return detail(u);
  });

  // ----- One account's own access -----
  // permissions: every permission the account should have now. What differs from its account type
  // is kept on the account ({ add, remove }); the rest follows the account type, even when it changes.
  sys('PUT', '/api/system/users/:id/access', (a) => {
    const u = found(a.params.id);
    if (u.role === 'admin') fail('Administrators always have every permission.');
    if (!STAFF_ROLES.includes(u.role)) fail('Students and parents have no permissions: what they see is set by Learn modules and parent links.');
    if (u.id === a.user.id) fail('You cannot change your own access.');
    const wanted = new Set((Array.isArray(a.body.permissions) ? a.body.permissions : []).map(String));
    const offered = new Set(accessGroups(u).flatMap((g) => g.permissions.map((p) => p.id)));
    const type = new Set(permissionsOf(u.role));
    for (const p of wanted) {
      if (type.has(p)) continue;
      if (!offered.has(p) || !grantable(u.role, p)) fail(`${roleLabel(u.role)} accounts cannot be given "${p}".`);
    }
    const add = [...wanted].filter((p) => !type.has(p)).sort();
    const remove = [...type].filter((p) => offered.has(p) && !wanted.has(p)).sort();
    const before = permissionsOfUser(u);
    if (add.length || remove.length) u.access = { add, remove };
    else delete u.access;
    const after = permissionsOfUser(u);
    const label = Object.fromEntries(PERMISSION_GROUPS.flatMap((g) => g.permissions));
    const changes = [...new Set([...before, ...after])].filter((p) => before.includes(p) !== after.includes(p)).sort()
      .map((p) => ({ field: label[p] || p, from: before.includes(p) ? 'Yes' : 'No', to: after.includes(p) ? 'Yes' : 'No' }));
    if (!changes.length) return detail(u);
    u.updatedAt = new Date().toISOString();
    // What an account may do changed: its sessions end, so it signs in again with the new access
    // (a fresh session, never one opened under the old permissions).
    ctx.signOutEverywhere(u.id);
    log(a, { kind: 'access', action: 'Changed an account\'s own access', target: u, changes, detail: `${u.access ? '' : 'Now follows the account type. '}Their sessions were ended.` });
    save();
    return detail(u);
  }, { body: { permissions: t.arr(t.str(80), 400) } });

  // Delete an account nobody has used for records (as in CORE's Users & Access); otherwise disable it,
  // so the records keep who made them.
  sys('DELETE', '/api/system/users/:id', (a) => {
    const u = found(a.params.id);
    const d = data();
    if (u.id === a.user.id) fail('You cannot delete your own account.');
    if (u.role === 'admin' && u.status === 'active' && activeAdmins().length <= 1) fail('Keep at least one active administrator.');
    const used = [
      [d.enrollments.some((e) => e.studentId === u.id), 'enrollment records'],
      [d.academicRecords.some((r) => r.studentId === u.id), 'an academic record'],
      [d.sections.some((s) => s.teacherId === u.id), 'sections'],
      [d.finAudit.some((e) => e.byId === u.id), 'Finance records'],
      [d.auditLog.some((e) => e.byId === u.id), 'Academic records'],
      [trail().some((e) => e.actorId === u.id && ['change', 'account', 'access', 'session', 'data'].includes(e.kind)), 'changes in the audit trail'],
    ].filter(([yes]) => yes).map(([, what]) => what);
    if (used.length) fail(`This account has ${used.join(', ')}. Disable it instead, so the records keep who made them.`);
    d.users.splice(d.users.indexOf(u), 1);
    ctx.tidyAvatars?.(); // its picture goes with it
    d.guardianLinks = d.guardianLinks.filter((l) => l.guardianId !== u.id && l.studentId !== u.id);
    d.studentProfiles = d.studentProfiles.filter((p) => p.studentId !== u.id);
    d.documentRequests = d.documentRequests.filter((r) => r.studentId !== u.id);
    d.studentHolds = (d.studentHolds || []).filter((h) => h.studentId !== u.id);
    forgetUser(d, u.id); // its notifications, and its name on others'
    ctx.signOutEverywhere(u.id);
    unlockUsername(u.username);
    log(a, { kind: 'account', action: 'Deleted an account', targetName: `${u.name} (${u.username}, ${roleLabel(u.role)})` });
    save();
    return { ok: true };
  });

  sys('POST', '/api/system/users/:id/reset-password', async (a) => {
    if (a.params.id === a.user.id) fail('Change your own password from the menu under your name.');
    found(a.params.id);
    validatePassword(a.body.password, data().settings.security);
    const passwordHash = await hashPasswordAsync(a.body.password);
    const u = found(a.params.id); // still there after the hash
    u.passwordHash = passwordHash;
    u.mustChangePassword = true;
    ctx.signOutEverywhere(u.id);
    unlockUsername(u.username);
    log(a, { kind: 'password', action: 'Reset a password', target: u, detail: 'A new password to change at the next sign-in; their sessions were ended and the username unlocked.' });
    save();
    return { ok: true };
  }, { body: { password: t.str(1000) } });
  // For someone who lost their phone and their recovery codes (after CORE's): they sign in with their
  // password alone and, if the school requires it, set up 2-step verification again.
  sys('POST', '/api/system/users/:id/reset-2fa', (a) => {
    if (a.params.id === a.user.id) fail('Change your own 2-step verification under My security.');
    const u = found(a.params.id);
    if (!u.twoFactor && !u.twoFactorPending) fail(`${u.name} does not use 2-step verification.`);
    delete u.twoFactor;
    delete u.twoFactorPending;
    ctx.signOutEverywhere(u.id);
    const required = twoFactorRequired(data().settings.security, u);
    log(a, { kind: 'password', action: 'Reset 2-step verification', target: u, detail: `Their authenticator app and recovery codes no longer work; their sessions were ended.${required ? ' The school requires it, so they set it up again at their next sign-in.' : ''}` });
    // They are told (the bell), so a reset they did not ask for does not go unnoticed.
    ctx.notify([u.id], {
      system: 'account', kind: '2fa-reset', title: `${a.user.name} reset your 2-step verification`,
      body: required ? 'Your authenticator app and recovery codes no longer work. You set it up again when you sign in. If you did not ask for this, tell the administrator.' : 'Your authenticator app and recovery codes no longer work. Set it up again under My security. If you did not ask for this, tell the administrator.',
      link: ownPageLink(ROLES[u.role]?.side, 'security'),
    }, { actorId: a.user.id });
    save();
    return detail(u);
  });
  sys('POST', '/api/system/users/:id/require-password-change', (a) => {
    const u = found(a.params.id);
    u.mustChangePassword = true;
    log(a, { kind: 'password', action: 'Asked for a new password at the next sign-in', target: u });
    save();
    return detail(u);
  });
  sys('POST', '/api/system/users/:id/sign-out', (a) => {
    const u = found(a.params.id);
    const n = sessionsOf(u.id).length;
    ctx.signOutEverywhere(u.id);
    log(a, { kind: 'session', action: 'Ended every session of an account', target: u, detail: `${n} session${n === 1 ? '' : 's'}` });
    return { ok: true, ended: n };
  });
  sys('POST', '/api/system/users/:id/unlock', (a) => {
    const u = found(a.params.id);
    const n = unlockUsername(u.username);
    log(a, { kind: 'access', action: 'Unlocked a username', target: u, detail: `${n} lock${n === 1 ? '' : 's'} cleared` });
    return { ok: true, cleared: n };
  });
  sys('POST', '/api/system/users/:id/unlink-sso', (a) => {
    const u = found(a.params.id);
    if (!u.ssoSubject) fail('This account is not linked to Keycloak.');
    delete u.ssoSubject;
    delete u.ssoName;
    delete u.ssoLinkedAt;
    ctx.signOutEverywhere(u.id);
    log(a, { kind: 'access', action: 'Unlinked an account from Keycloak', target: u, detail: 'The next Keycloak sign-in links it again by its email or username.' });
    save();
    return detail(u);
  });

  // ----- Sessions -----
  sys('GET', '/api/system/sessions', ({ adminToken }) => {
    const mine = sides.admin.idOf(adminToken);
    const users = new Map(data().users.map((u) => [u.id, u]));
    return allSessions()
      .map((s) => {
        const u = users.get(s.userId);
        return { ...s, name: u?.name || '(deleted account)', username: u?.username || '', role: u?.role || '', roleLabel: roleLabel(u?.role), sideLabel: sideLabel(s.side), mine: s.side === 'admin' && s.id === mine, createdAt: new Date(s.createdAt).toISOString(), lastSeen: new Date(s.lastSeen).toISOString(), expires: new Date(s.expires).toISOString() };
      })
      .sort((a, b) => b.lastSeen.localeCompare(a.lastSeen));
  });
  sys('DELETE', '/api/system/sessions/:id', (a) => {
    const s = allSessions().find((x) => x.id === a.params.id) || fail('That session has already ended.', 404);
    if (s.side === 'admin' && s.id === sides.admin.idOf(a.adminToken)) fail('That is this session: sign out instead.');
    sides[s.side].destroyById(s.id);
    const u = data().users.find((x) => x.id === s.userId);
    log(a, { kind: 'session', action: 'Ended a session', target: u || null, detail: `${sideLabel(s.side)}${s.ip ? ` · from ${s.ip}` : ''}` });
    return { ok: true };
  });
  // Everyone else signs in again: after a suspected break-in, or before maintenance.
  sys('POST', '/api/system/sessions/end-others', (a) => {
    const mine = sides.admin.idOf(a.adminToken);
    let n = 0;
    for (const s of allSessions()) if (!(s.side === 'admin' && s.id === mine)) (sides[s.side].destroyById(s.id), n++);
    log(a, { kind: 'session', action: 'Ended everyone else\'s sessions', detail: `${n} session${n === 1 ? '' : 's'}` });
    return { ok: true, ended: n };
  });

  // ----- Locked sign-ins -----
  sys('GET', '/api/system/locks', () => locks().sort((a, b) => b.until.localeCompare(a.until)));
  sys('POST', '/api/system/locks/clear', (a) => {
    const key = String(a.body.key || '');
    const l = locks().find((x) => x.key === key) || fail('That lock has already opened.', 404);
    throttle.reset(key);
    const u = data().users.find((x) => x.id === l.accountId);
    log(a, { kind: 'access', action: 'Unlocked a username', target: u || null, targetName: u ? '' : l.username, detail: l.ip ? `On ${l.ip}` : 'Everywhere' });
    return { ok: true };
  });


  // ----- Audit trail -----
  sys('GET', '/api/system/audit', (a) => {
    const { query } = a;
    const f = { q: query.q, source: query.source, kind: query.kind, system: query.system, outcome: query.outcome, userId: query.userId, from: query.from, to: query.to };
    const all = everything();
    const list = filterTrail(all, f);
    if (query.format === 'csv') {
      log(a, { kind: 'data', action: 'Downloaded the audit trail', detail: `${list.length} entr${list.length === 1 ? 'y' : 'ies'}${Object.entries(f).filter(([, v]) => v).map(([k, v]) => `; ${k}: ${v}`).join('')}`.slice(0, 400) });
      return { raw: trailCsv(list), type: 'text/csv', headers: { 'Content-Disposition': `attachment; filename="atlas-audit-trail-${new Date().toISOString().slice(0, 10)}.csv"` } };
    }
    const size = 50;
    const pages = Math.max(1, Math.ceil(list.length / size));
    const page = Math.min(pages, Math.max(1, Number(query.page) || 1));
    const who = query.userId ? data().users.find((u) => u.id === query.userId) : null;
    // The sealed chain (source 'trail') is tamper-evident; the Settings, Finance and Academic rows
    // come from the data file and are restored with a backup, so they are not part of the seal. Tell
    // the page how many of everything there is sit outside the chain, so the "Intact" notice is honest.
    const unsealed = all.filter((e) => e.source !== 'trail').length;
    return {
      total: list.length, page, pages, entries: list.slice((page - 1) * size, page * size),
      user: who ? { id: who.id, name: who.name } : null,
      labels: { systems: SYSTEM_LABELS, kinds: KIND_LABELS, sources: SOURCE_LABELS },
      kept: { trail: trail().length, oldest: trail()[0]?.at || null, file: Boolean(ctx.auditLog.file), sealed: trail().length, unsealed },
      check: ctx.auditLog.verify(),
    };
  });

}

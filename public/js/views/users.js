import { api } from '../api.js';
import { ctx, roleLabel } from '../state.js';
import { ROLES } from '/shared/roles.js';
import { html, mount, badge, toast, modal, confirmDialog } from '../ui.js';
import { avatar, loadAvatars } from '../avatars.js';
import { MICROSOFT_OFFERED } from '/shared/sso.js';
import { companyRoleOf } from '/shared/profile.js';

const ROLE_BADGE = { admin: 'maroon', hr: 'blue', payroll: 'amber', it: 'green', support: 'maroon-soft', sales: 'brand', salesmgr: 'brand', pm: 'green', employee: 'gray' };

function fmtWhen(iso) {
  if (!iso) return 'Never';
  return new Date(iso).toLocaleString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function userForm(user, employees, isNew) {
  const role = user.role || 'employee';
  return html`
    <div class="grid two">
      <label class="field span-2"><span>Full name</span><input name="name" value="${user.name || ''}" required /></label>
      <label class="field span-2"><span>Role in the company</span><input name="companyRole" value="${user.companyRole || ''}" maxlength="60" placeholder="Empty: their job title, or account type" autocomplete="off" />
        <small class="muted">Shown on their profile and beside their name, e.g. Software Engineer. Empty means Employee. It does not change what they can open.</small></label>
      <label class="field"><span>Username</span><input name="username" value="${user.username || ''}" autocapitalize="none" spellcheck="false" required /></label>
      <label class="field"><span>Account type</span>
        <select name="role" ${user.id === ctx.user.id ? 'disabled' : ''}>${Object.entries(ROLES).map(([key, r]) => html`<option value="${key}" ${key === role ? 'selected' : ''}>${r.label}</option>`)}</select>
      </label>
      <p class="muted small span-2 role-hint"></p>
      <label class="field span-2"><span>Linked employee record <small class="muted link-note"></small></span>
        <select name="employeeId">
          <option value="">— None —</option>
          ${employees.map((e) => html`<option value="${e.id}" ${e.id === user.employeeId ? 'selected' : ''}>${e.lastName}, ${e.firstName} (${e.employeeNo})</option>`)}
        </select>
        <small class="muted">Lets the person see their own attendance and payslips.</small>
      </label>
      <label class="field span-2"><span>Sign-in email <small class="muted">(optional)</small></span><input type="email" name="email" value="${user.email || ''}" autocomplete="off" spellcheck="false" placeholder="name@company.com" />
        <small class="muted">For single sign-on (Keycloak): the person's email in Keycloak (usually their work email). Keycloak sign-in finds the account only by this, and only when Keycloak has verified that email. Whoever has this email in Keycloak can sign in here.</small></label>
      ${isNew
        ? html`
          <label class="field"><span>Temporary password</span><input type="text" name="password" autocomplete="off" required /><small class="muted">At least 8 characters. Share it with the person privately.</small></label>
          <label class="field check span-2"><input type="checkbox" name="mustChangePassword" checked /> <span>Ask them to choose a new password at first sign-in</span></label>`
        : html`<label class="field check span-2"><input type="checkbox" name="active" ${user.active ? 'checked' : ''} ${user.id === ctx.user.id ? 'disabled' : ''} /> <span>Account is active (can sign in)</span></label>`}
    </div>`;
}

function wireRoleHints(form) {
  const roleSel = form.querySelector('[name=role]');
  const sync = () => {
    form.querySelector('.role-hint').textContent = ROLES[roleSel.value].description;
    form.querySelector('.link-note').textContent = roleSel.value === 'employee' ? '(required)' : '(optional)';
  };
  roleSel.addEventListener('change', sync);
  sync();
}

// Single sign-on (0.83; Keycloak, and Microsoft while it is parked): whether the account is linked, can
// be matched by its sign-in email, or has none. A linked account whose sign-in email is not the email it
// is linked with says so (the link counts, not the email).
function linkCell(u, link) {
  if (link) {
    const differs = link.email && u.email && link.email !== u.email;
    return html`${badge('Linked', 'green')}<small>${link.email || ''}</small>${differs ? html`<small class="warn">Sign-in email is now ${u.email}</small>` : ''}`;
  }
  if (u.email) return html`<span class="muted">Not yet</span><small>${u.email}</small>`;
  return badge('No sign-in email', 'amber');
}

export async function usersView(el, params = {}, query = {}) {
  const [users, employees] = await Promise.all([api.get('/api/users'), api.get('/api/employees'), loadAvatars()]);
  employees.sort((a, b) => a.lastName.localeCompare(b.lastName));
  const empById = new Map(employees.map((e) => [e.id, e]));
  const reload = () => usersView(el, params, query);
  users.sort((a, b) => Object.keys(ROLES).indexOf(a.role) - Object.keys(ROLES).indexOf(b.role) || a.name.localeCompare(b.name));
  // The Keycloak column: once the company uses Keycloak sign-in, or anyone is linked (or the list of
  // accounts without a sign-in email is open). Microsoft's only while it is offered (parked in 0.83).
  const noEmail = query.filter === 'no-email';
  const kc = Boolean(ctx.keycloakSignIn?.on) || users.some((u) => u.keycloakLinked) || noEmail;
  const ms = MICROSOFT_OFFERED && (Boolean(ctx.microsoftSignIn?.enabled) || users.some((u) => u.microsoftLinked));
  const shown = noEmail ? users.filter((u) => u.active && !u.email) : users;

  mount(el, html`
    <header class="page-head">
      <div><h1>Users &amp; Access</h1><p class="muted">Who can sign in, with which account type, and how they sign in.</p></div>
      <div class="actions"><button class="btn primary" id="add-user">+ Add user</button></div>
    </header>
    ${noEmail ? html`<p class="card muted small" role="status"><strong>${shown.length} active account${shown.length === 1 ? ' has' : 's have'} no sign-in email</strong>, so ${shown.length === 1 ? 'it' : 'they'} cannot use Keycloak sign-in yet (the password still works). Give each a <strong>Sign-in email</strong> (Edit), or use <a href="#/admin/security">Fill sign-in emails from HR work emails</a> under Keycloak sign-in. <a href="#/admin/users">Show everyone</a></p>` : ''}
    <section class="card scroll-x">
      <table class="table">
        <thead><tr><th>User</th><th>Account type</th><th>Linked employee</th><th>Status</th><th>2-step</th>${kc ? html`<th>Keycloak</th>` : ''}${ms ? html`<th>Microsoft</th>` : ''}<th>Last sign-in</th><th></th></tr></thead>
        <tbody>${shown.map((u) => {
          const emp = empById.get(u.employeeId);
          return html`<tr>
            <td><div class="person">${avatar(u.id, u.name)}
              <div><strong><a class="person-link" href="#/people/${u.id}">${u.name}</a>${u.id === ctx.user.id ? html` <span class="muted you">(you)</span>` : ''}</strong><small>${companyRoleOf(u, { position: emp?.position })} · ${u.username}</small></div></div></td>
            <td>${badge(roleLabel(u.role), ROLE_BADGE[u.role])}${u.role !== 'admin' && typeof u.helpdeskAgent === 'boolean' ? html`<small><a href="#/admin/access">${u.helpdeskAgent ? '+ Helpdesk agent' : 'Helpdesk agent access removed'}</a></small>` : ''}${u.role !== 'admin' && typeof u.crmAccess === 'boolean' ? html`<small><a href="#/admin/access">${u.crmAccess ? '+ Sales & CRM' : 'Sales & CRM access removed'}</a></small>` : ''}${u.role !== 'admin' && typeof u.pmAccess === 'boolean' ? html`<small><a href="#/admin/access">${u.pmAccess ? '+ Projects' : 'Projects access removed'}</a></small>` : ''}</td>
            <td>${emp ? html`<a href="#/employees/${emp.id}">${emp.firstName} ${emp.lastName}</a>` : html`<span class="muted">—</span>`}</td>
            <td>${u.active ? badge('Active', 'green') : badge('Disabled', 'gray')} ${u.mustChangePassword ? badge('Temp. password', 'amber') : ''} ${u.demo ? badge('Demo', 'gray') : ''}</td>
            <td>${u.twoFactorEnabled ? badge('On', 'green') : u.twoFactorRequired ? badge('Not set up', 'amber') : html`<span class="muted">Off</span>`}</td>
            ${kc ? html`<td>${linkCell(u, u.keycloakLinked)}</td>` : ''}
            ${ms ? html`<td>${linkCell(u, u.microsoftLinked)}</td>` : ''}
            <td>${fmtWhen(u.lastLoginAt)}${u.sessions ? html`<small>Signed in on ${u.sessions} device${u.sessions === 1 ? '' : 's'}</small>` : ''}</td>
            <td class="row-actions">
              <button class="link" data-edit="${u.id}">Edit</button>
              <button class="link" data-reset="${u.id}">Reset password</button>
              ${u.sessions && u.id !== ctx.user.id ? html`<button class="link" data-signout="${u.id}">Sign out everywhere</button>` : ''}
              ${u.twoFactorEnabled && u.id !== ctx.user.id ? html`<button class="link" data-tfa="${u.id}">Reset 2-step</button>` : ''}
              ${u.keycloakLinked ? html`<button class="link" data-kc-unlink="${u.id}">Unlink Keycloak</button>` : ''}
              ${MICROSOFT_OFFERED && u.microsoftLinked ? html`<button class="link" data-unlink="${u.id}">Unlink Microsoft</button>` : ''}
              ${u.avatar && u.id !== ctx.user.id ? html`<button class="link" data-pic="${u.id}">Remove picture</button>` : ''}
              ${u.id === ctx.user.id ? '' : html`<button class="link danger" data-delete="${u.id}">Delete</button>`}
            </td>
          </tr>`;
        })}</tbody>
      </table>
    </section>
    <p class="muted small">What each account type may do is under <a href="#/admin/roles">Roles &amp; permissions</a>; access given to one person on top of it (service desk, Sales & CRM, Projects) is under <a href="#/admin/access">Access grants</a>. HR Managers and Payroll Officers linked to an employee record also get the “My account” pages.</p>`);

  el.querySelector('#add-user').addEventListener('click', () => {
    const { form } = modal({
      title: 'Add user',
      submitLabel: 'Create user',
      body: userForm({}, employees, true),
      onSubmit: async (f) => {
        const fd = new FormData(f);
        await api.post('/api/users', {
          name: fd.get('name'), username: fd.get('username'), role: fd.get('role'), employeeId: fd.get('employeeId'), companyRole: fd.get('companyRole'), email: fd.get('email'),
          password: fd.get('password'), mustChangePassword: fd.has('mustChangePassword'),
        });
        toast(`User ${fd.get('username')} created.`);
        reload();
      },
    });
    wireRoleHints(form);
    // Pre-fill the name when an employee is picked first.
    form.querySelector('[name=employeeId]').addEventListener('change', (e) => {
      const emp = empById.get(e.target.value);
      const name = form.querySelector('[name=name]');
      if (emp && !name.value) name.value = `${emp.firstName} ${emp.lastName}`;
    });
  });

  el.querySelector('tbody').addEventListener('click', async (e) => {
    const t = e.target;
    const user = users.find((u) => u.id === (t.dataset.edit || t.dataset.reset || t.dataset.delete || t.dataset.signout || t.dataset.tfa || t.dataset.pic || t.dataset.unlink || t.dataset.kcUnlink));
    if (!user) return;

    // Sign in with Keycloak: forget the link (a wrong match, or a new Keycloak user for the person).
    if (t.dataset.kcUnlink && (await confirmDialog(`Unlink ${user.name}'s Keycloak user (${user.keycloakLinked.email || 'linked'})? They are signed out of CORE everywhere. Their next Keycloak sign-in links the account again by its sign-in email, to whichever Keycloak user has that verified email then.`, { title: 'Unlink Keycloak user', confirmLabel: 'Unlink' }))) {
      try {
        await api.post(`/api/users/${user.id}/keycloak/unlink`);
        toast('Keycloak user unlinked.');
      } catch (err) {
        toast(err.message, 'error');
      }
      reload();
    }

    // Sign in with Microsoft (parked): forget the link (a wrong match, or a new Microsoft account for the person).
    if (t.dataset.unlink && (await confirmDialog(`Unlink ${user.name}'s Microsoft account (${user.microsoftLinked.email || 'linked'})? They are signed out. Their next Microsoft sign-in links the account again by its sign-in email, to whichever Microsoft account has that sign-in name then.`, { title: 'Unlink Microsoft account', confirmLabel: 'Unlink' }))) {
      try {
        await api.post(`/api/users/${user.id}/microsoft/unlink`);
        toast('Microsoft account unlinked.');
      } catch (err) {
        toast(err.message, 'error');
      }
      reload();
    }

    if (t.dataset.signout && (await confirmDialog(`Sign ${user.name} out of CORE on every device? They can sign in again with their password.`, { title: 'Sign out everywhere', confirmLabel: 'Sign out', danger: false }))) {
      const { signedOut } = await api.post(`/api/users/${user.id}/sign-out`);
      toast(`${user.name} was signed out of ${signedOut} device${signedOut === 1 ? '' : 's'}.`);
      reload();
    }
    if (t.dataset.tfa && (await confirmDialog(`Turn off 2-step verification for ${user.name}? Do this only when they lost their phone and their recovery codes, and you have confirmed who they are. They are signed out, sign in with their password, and set it up again if the company requires it.`, { title: 'Reset 2-step verification', confirmLabel: 'Reset 2-step' }))) {
      try {
        await api.post(`/api/users/${user.id}/2fa/reset`);
        toast('2-step verification was reset.');
      } catch (err) {
        toast(err.message, 'error');
      }
      reload();
    }

    // A picture that should not be there (theirs to change: My picture in their menu).
    if (t.dataset.pic && (await confirmDialog(`Remove ${user.name}'s profile picture? Their initials show instead; they can add another one. This is noted in the audit log.`, { title: 'Remove picture', confirmLabel: 'Remove picture' }))) {
      try {
        await api.del(`/api/users/${user.id}/avatar`);
        toast('Picture removed.');
      } catch (err) {
        toast(err.message, 'error');
      }
      reload();
    }

    if (t.dataset.edit) {
      const { form } = modal({
        title: `Edit ${user.name}`,
        body: userForm(user, employees, false),
        onSubmit: async (f) => {
          const fd = new FormData(f);
          const saved = await api.put(`/api/users/${user.id}`, {
            name: fd.get('name'), username: fd.get('username'), employeeId: fd.get('employeeId'), companyRole: fd.get('companyRole'), email: fd.get('email'),
            role: user.id === ctx.user.id ? user.role : fd.get('role'),
            active: user.id === ctx.user.id ? true : fd.has('active'),
          });
          // A new sign-in email on an account linked to Keycloak (or Microsoft): the link stays (said, not undone).
          toast(saved.notice ? `User updated. ${saved.notice}` : 'User updated.');
          if (user.id === ctx.user.id) return location.reload();
          reload();
        },
      });
      wireRoleHints(form);
    }

    if (t.dataset.reset) {
      modal({
        title: `Reset password: ${user.name}`,
        submitLabel: 'Reset password',
        body: html`<label class="field"><span>New temporary password</span><input type="text" name="password" autocomplete="off" required /></label>
          <p class="muted small">${user.username} will be signed out and asked to choose a new password the next time they sign in.</p>`,
        onSubmit: async (f) => {
          await api.post(`/api/users/${user.id}/reset-password`, { password: new FormData(f).get('password') });
          toast('Password reset.');
          reload();
        },
      });
    }

    if (t.dataset.delete && (await confirmDialog(`Delete the account "${user.username}"? They will no longer be able to sign in. Their employee record is not affected.`))) {
      try {
        await api.del(`/api/users/${user.id}`);
        toast('User deleted.');
        reload();
      } catch (err) {
        toast(err.message, 'error');
      }
    }
  });
}

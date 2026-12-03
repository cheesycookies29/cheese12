# Sign in with Microsoft: the guide text, shelved (0.83)

Sign in with Microsoft was built and security-reviewed twice for 0.83, then **parked**: 0.83.0 ships
Sign in with Keycloak instead, on the same OpenID Connect engine (`server/oidc.js`). The Microsoft code
and its tests stay in the repository (`server/sso.js`, `server/sso-routes.js`,
`public/js/views/admin/microsoft.js`, `test/sso.test.js`, `test/support/fake-microsoft.js`); with
`MICROSOFT_OFFERED = false` in `shared/sso.js` nothing of it is shown and its routes answer "off".

To offer it again: set `MICROSOFT_OFFERED` to `true`, put the sections below back into the guides
(`docs/guides/admin.md`, `getting-started.md`, `employee.md`, `whats-new.md`), put the screenshot
entries back into `docs/guides/screenshots.json` and take them (`npm run guides:screenshots -- <file>`),
add `login.microsoftonline.com` back to the outbound note in `deploy/aws/EC2.md`, and run `npm test`
and `npm run journeys` (the Microsoft journey is in git history: `git show 7008672:scripts/journeys.mjs`).

## Administrator's guide (admin.md, after "Set up Keycloak sign-in")

### Set up Microsoft sign-in

With Microsoft sign-in, people can sign in to CORE with their company Microsoft 365 account (**Sign in with Microsoft** on the sign-in page). It is always optional: the username and password keep working for everyone, so nobody is locked out when Microsoft is down or an account is not set up yet. It is off until you set it up. CORE creates no accounts: a Microsoft account signs in the existing, active CORE account whose **Sign-in email** is that Microsoft account's sign-in name, and only for your company's own Microsoft directory and email domains.

**In Microsoft Entra** (entra.microsoft.com, as a Microsoft 365 administrator):

1. Open **Identity → Applications → App registrations** and click **New registration**.
2. **Name:** *CORE ERP*. **Supported account types:** *Accounts in this organizational directory only (single tenant)*.
3. **Redirect URI:** choose **Web** and paste the **Redirect URI** CORE shows under **Admin panel → Sign-in & security → Microsoft sign-in** (click **Copy** there), for example `https://ltdc-core.com/api/auth/microsoft/callback`. It must match exactly. Click **Register**.
4. On the app's **Overview**, copy the **Application (client) ID** and the **Directory (tenant) ID**.
5. Open **Certificates & secrets → Client secrets → New client secret**. Name it *CORE*, choose an expiry (24 months at most), and click **Add**. Copy its **Value** at once: Entra shows it only this once. Put a reminder in your calendar a month before it expires.
6. Open **API permissions**. **Microsoft Graph → User.Read** is there already; click **Add a permission → Microsoft Graph → Delegated permissions** and tick **openid** and **profile**. Click **Grant admin consent for** your company, so nobody is asked to consent.
7. Open **Token configuration → Add optional claim → ID** and tick **acct**, **idp** and **upn**, then **Add**. CORE uses them to refuse guest accounts from other organisations.
8. Open **Enterprise applications → CORE ERP → Properties**, set **Assignment required?** to **Yes** and save; then under **Users and groups** add your staff (or a group of them). Only people assigned there can use Microsoft sign-in, so guests invited into your directory cannot.
9. Under **External Identities → External collaboration settings**, make sure only administrators (or people you choose) can invite guests.

**In CORE:**

1. Open **Admin panel → Sign-in & security** and scroll to **Microsoft sign-in**.
2. Paste the **Directory (tenant) ID** and the **Application (client) ID**, and the client secret's **Value** under **Client secret**. Type your **Allowed email domains**, for example *lancastertechdev.com* (several with commas).
3. Click **Test the connection**. CORE checks that it can reach your directory at Microsoft, read Microsoft's signing keys, and that the app and its secret work, and says plainly what to fix if not.
4. Under **Microsoft sign-in**, choose *On, alongside username and password*. The **Sign in with Microsoft** button then shows above the username and password, with an *or* line between them; either way works. *Off* hides the button.
5. Click **Save Microsoft sign-in**.
6. Give each account its **Sign-in email** (below). Until it has one, that person keeps signing in with their password.

![Microsoft sign-in settings](admin-microsoft-signin.jpg)

**Sign-in emails.** Microsoft sign-in finds an account only by its **Sign-in email** (**Users & Access → Edit**), which only administrators can set. It must be the person's Microsoft 365 sign-in name (their user principal name, usually their work email address, as on the Microsoft sign-in page), in an allowed domain. CORE does not use the email address a Microsoft account shows elsewhere, nor the work email on the employee record (HR can change that), so changing an employee record never lets anyone into an account. Whoever has that sign-in name at Microsoft can sign in to the account, administrators' accounts included: check each one.

**Fill sign-in emails from HR work emails.** To start, you can copy the work emails HR keeps on the employee records:

1. Under **Microsoft sign-in**, click **Fill sign-in emails from HR work emails…**.
2. The list shows each account that has no sign-in email yet and whose employee record has a work email in an allowed domain: the account, its sign-in email now (none) and the HR work email. Nothing is ticked.
3. Under *… accounts left as they are*, CORE lists the others and why: administrators' accounts (type theirs yourself), accounts that already have a sign-in email, work emails outside the allowed domains, a work email that is already another account's sign-in email or is on two employee records, and records without a work email.
4. Tick the accounts to fill in (the box at the top ticks all), check the addresses, and click **Fill in the ticked accounts**. HR can edit work emails, so check that each address really is that person's own before you tick it, especially for accounts with powerful roles (payroll, HR, sales manager).

![Fill sign-in emails from HR work emails](admin-microsoft-fill.jpg)

Only the ticked accounts change, and only if their work email is still the one shown (if HR changed it meanwhile, CORE leaves it and says so). Each one is in the **Audit log** (*Filled in a sign-in email from HR*).

How an account is found, at someone's first Microsoft sign-in: CORE compares the Microsoft sign-in name with each account's **Sign-in email**. Then it remembers that Microsoft account on the CORE account (**Linked** in Users & Access) and finds it by that link from then on, so a change of name at Microsoft does not matter, and a name later given to someone new cannot reach the old account. Changing the **Sign-in email** of an account that is already linked does not undo the link: CORE says so when you save, records it in the audit log, and **Users & Access** shows the new sign-in email under the linked one. Click **Unlink Microsoft** if the account should be linked again by its new sign-in email.

What is refused: a Microsoft account from another directory, a guest account (invited from another organisation), a sign-in name outside the allowed domains, no CORE account with that sign-in email, two accounts with the same one, a disabled account, and a CORE account already linked to a different Microsoft account. The sign-in page says only *CORE couldn't sign you in with Microsoft. Ask your administrator.*, so it tells nobody which accounts exist; the reason is in the **Audit log** (*Microsoft sign-in failed*). Look there when someone asks.

> **Note:** A sign-in with Microsoft does not ask for CORE's 2-step code: Microsoft's own checks (your company's multi-factor authentication in Microsoft 365) count instead. A sign-in with a password still uses CORE's 2-step verification, temporary passwords and the 2-step policy, as before.

**When the client secret expires**, Microsoft sign-in stops working (*CORE could not confirm your Microsoft sign-in*; the audit log says *the client secret has expired*). Everyone can still sign in with their password. In Entra, add a new client secret (step 5 above); in CORE, click **Replace** under **Client secret**, paste the new Value, **Test the connection** and save. Then delete the old secret in Entra.

**Backups.** A restore, and **Erase all data**, keep the Microsoft sign-in settings of this server as they are: the client secret is encrypted with this server's key and could not be read from a backup anyway, and a backup must not turn sign-in on or point it at another directory. The accounts in a backup keep their sign-in emails and Microsoft links. On a new server, set up Microsoft sign-in again (the same Entra app, with a new client secret, and the new server's redirect URI added in Entra).

### See who uses Microsoft sign-in, and unlink an account

1. Open **Admin panel → Users & Access**. Once Microsoft sign-in is on, the **Microsoft** column shows, for each account, **Linked** (with the Microsoft sign-in name), *Not yet* (with the sign-in email it will be matched on), or **No sign-in email**.
2. An account with **No sign-in email** cannot use Microsoft sign-in yet (its password still works). Click **Edit** and type its **Sign-in email**, or use **Fill sign-in emails from HR work emails** (above). Under **Admin panel → Sign-in & security → Microsoft sign-in**, the link *… active accounts have no sign-in email* lists them all.
3. To unlink (the wrong person was matched, or the person has a new Microsoft account), click **Unlink Microsoft** on the row and confirm. They are signed out; their next Microsoft sign-in links the account again by its sign-in email.

![Users & Access with the Microsoft column](admin-users-microsoft.jpg)

Unlinking is in the audit log (*Unlinked a Microsoft account*).

### Questions

**Microsoft is down. Can we still sign in?**
Yes: everyone signs in with their username and password, as always. Microsoft sign-in is only ever an extra way in.

**What does CORE keep from Microsoft?**
Only the Microsoft account's identifiers (object and directory IDs) and its sign-in name, on the CORE account, to find it again. CORE never keeps Microsoft's tokens, and the client secret is kept encrypted and never shown again. CORE needs to reach `login.microsoftonline.com` over HTTPS.

## Getting started (getting-started.md)

### Sign in with Microsoft

When your company has set it up, the sign-in page shows **Sign in with Microsoft** above the username, and you can use your company Microsoft 365 account (the one for Outlook and Teams) instead of your CORE password. It is optional: your username and password keep working too.

1. Open CORE's address and choose **Sign in with Microsoft**.
2. Microsoft's page opens. Pick your work account, or type your work email and Microsoft password, and confirm the sign-in as your company asks (for example in the Microsoft Authenticator app).
3. Microsoft sends you back to CORE, signed in. The CORE home opens.

![Sign in with Microsoft](getting-started-signin-microsoft.jpg)

CORE does not ask for its own 2-step code after a Microsoft sign-in: Microsoft's checks count instead. The first time, CORE finds your account by the sign-in email your administrator gave it (your Microsoft 365 sign-in name) and remembers your Microsoft account from then on.

If it does not work, CORE says so in red under the card: *CORE couldn't sign you in with Microsoft. Ask your administrator.* (your administrator can see why), or *The Microsoft sign-in took too long, or was started in another window. Try again.* You can always sign in with your username and password instead.

### Questions

**Sign in with Microsoft says CORE couldn't sign me in. What do I do?**
Ask an administrator, and sign in with your username and password meanwhile. CORE matches your Microsoft account to your CORE account only by the account's **Sign-in email**, which an administrator sets (the work email on your employee record is not enough). Use the same Microsoft account each time: once linked, your CORE account stays with that Microsoft account.

## Employee guide (employee.md, "Before you start")

- If your company has Microsoft sign-in, choose **Sign in with Microsoft** on the sign-in page and use your work Microsoft 365 account (see [Sign in with Microsoft](getting-started#sign-in-with-microsoft)). CORE does not ask for its own 2-step code then.
- To change your password, click your name at the top right and choose **Change password**. Your password keeps working when your company has Microsoft sign-in.

## What's new (as it was written for 0.83)

### Sign in with Microsoft (0.83)
- **Sign in with Microsoft**: your company can let people sign in to CORE with their company Microsoft 365 account. It is optional: everyone's username and password keep working. It is off until an administrator sets it up; nothing changes for anyone before then. See [Sign in with Microsoft](getting-started#sign-in-with-microsoft).
- Administrators set it up under **Admin panel → Sign-in & security → Microsoft sign-in**: the app registered in Microsoft Entra, the client secret (kept encrypted, never shown again), the allowed email domains, the redirect URI to copy into Entra, **Test the connection**, and *Off* or *On, alongside username and password*. See [Set up Microsoft sign-in](admin#set-up-microsoft-sign-in).
- CORE creates no accounts: a Microsoft account signs in the CORE account whose **Sign-in email** (set by an administrator in **Users & Access**) is its Microsoft sign-in name, and is remembered on it. **Fill sign-in emails from HR work emails** shows which accounts could take the work email on their employee record, and why others are left out; only the accounts you tick are filled in. **Users & Access** shows who is linked, who has no sign-in email yet, and **Unlink Microsoft**. See [See who uses Microsoft sign-in, and unlink an account](admin#see-who-uses-microsoft-sign-in-and-unlink-an-account).
- When a Microsoft sign-in is refused, the sign-in page says only *CORE couldn't sign you in with Microsoft. Ask your administrator.*; the reason is in the audit log.
- A Microsoft sign-in does not ask for CORE's 2-step code: Microsoft's checks count instead. Signing in with a password works as before, 2-step verification included.
- A backup restore and **Erase all data** keep this server's Microsoft sign-in settings.

## Screenshots (docs/guides/screenshots.json)

```json
{"file": "admin-microsoft-signin.jpg", "fresh": true, "user": "admin", "api": [["PUT", "/api/security-settings/microsoft", {"mode": "on", "tenantId": "3f6c2a1e-8b4d-4c7a-9e21-5d0b7f8a6c34", "clientId": "a9d47e10-2c3b-4f5e-8d61-7b0c9e2f4a18", "clientSecret": "Xq48Q~guide.screenshot-secret-value_7Fh2", "domains": "lancastertechdev.com, example.com"}]], "url": "/#/admin/security", "scroll": "#ms-form .actions", "wait": 1200},
{"file": "admin-microsoft-fill.jpg", "user": "admin", "url": "/#/admin/security", "click": ["#ms-fill", ".modal .ms-fill-table tbody tr:nth-child(1) [name=pick]", ".modal .ms-fill-table tbody tr:nth-child(2) [name=pick]"], "wait": 1000},
{"file": "admin-users-microsoft.jpg", "user": "admin", "api": [["GET", "/api/security-settings/microsoft/sign-in-emails", null, "plan"], ["POST", "/api/security-settings/microsoft/sign-in-emails", {"accounts": [{"id": "{saved:plan.rows.0.id}", "email": "{saved:plan.rows.0.proposed}"}, {"id": "{saved:plan.rows.1.id}", "email": "{saved:plan.rows.1.proposed}"}, {"id": "{saved:plan.rows.2.id}", "email": "{saved:plan.rows.2.proposed}"}]}]], "url": "/#/admin/users", "wait": 1000},
{"file": "getting-started-signin-microsoft.jpg", "user": "admin", "api": [["POST", "/api/auth/logout"]], "url": "/", "wait": 900}
```

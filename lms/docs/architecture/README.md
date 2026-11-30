# Lancaster ATLAS: architecture

![Lancaster ATLAS architecture](atlas-architecture.png)

`atlas-architecture.svg` is the source; `node docs/architecture/render.js` (from `lms/`, with Playwright) makes the PNG and the one-page A4 landscape PDF. Everything comes from the code and deploy files; line numbers are as of v0.8.0-alpha.

## The layers

**1. Users.** Fifteen account types (`shared/roles.js`), on three "sides", each with its own session cookie (`server/auth.js:261-263`): *portal* (students, teachers, parents and guardians), *admin* (administrators, registrars, deans) and *hris* (HR, payroll, accountant, budget, cashier, supply, approver, staff, job applicants). Signed out, anyone may register as a student (pending until the registrar admits them), see job openings, open a document link (`/share/:token`) or check an issued document (`/verify/:code`).

**2. Edge.** By default a DuckDNS name points at the instance's Elastic IP (`deploy/aws/duckdns-update.sh`). Optionally the school's domain is proxied by Cloudflare, set up from System → Cloudflare (`server/cloudflare.js`) and applied by a root helper (`deploy/aws/cloudflare-apply.sh`). The security group opens only 80 and 443 (`deploy/aws/lms-ec2.yaml`). Caddy terminates TLS and forwards to `127.0.0.1:3100` (`deploy/aws/Caddyfile`); ATLAS believes `X-Forwarded-For` only from a proxy on the same machine (`server/ratelimit.js:13`).

**3. ATLAS server.** One Node.js process, standard library only, run by `ltdc-lms.service` (restart always; write access to `data/` only). `server.js` listens on `HOST`/`PORT` (`server.js:16-17`), serves the static app shells (`server.js:162`), refuses API calls for unknown Host names (`server.js:220-227`) and sets CSP and security headers. Every `/api/` call goes to the router in `server/api.js`, where each of the 685 routes is declared with `route(method, pattern, access, handler)` (`server/api.js:240`). Cross-cutting services reach every module through the router's `ctx` (`server/api.js:252-270`): sessions, SSO, 2-step verification, roles, settings, notifications, audit, rate limits, downloads, forms, numbering, monitoring and the server key.

**4. Domain modules.** Registered on the same router (`server/api.js:783-1014`): Learn (`classroom.js`, `quiz.js`, `guardian.js`…), Academic (`academic.js`, `enrollment.js`, `fees.js`), People (`hris*.js`, `recruitment*.js`, `plantilla.js`, `appointment.js`…), Finance (`finance*.js`), Documents (`documents.js`, `dms/`), Tools (`tools-pdf.js` with its own PDF engine, `pdf/`), Help (`guides.js` over `docs/guides/`) and Admin & System (`admin.js`, `system.js`, `config.js`).

**5. Storage.** All in the data folder (`/opt/ltdc-lms/data` on the server). `db.json` is one JSON document: 98 top-level keys, of which 86 are collections (`emptyData`, `server/db.js:100`). It is read whole at start and rewritten whole on every save, through a temporary file and a rename (`server/db.js:274-278`). The audit trail is its own append-only, hash-chained file, `audit-log.jsonl` (`server/audit.js:83-85`). Documents, forms and job applicants' files are encrypted blobs (AES-256-GCM, `server/dms/blobs.js`) under keys derived from `server.key` (`server/secrets.js`); Learn uploads (`files/`) and profile pictures (`avatars/`) are stored as they came. Sessions, rate-limit counters and download places live in memory only.

**6. Operations.** Set up at first boot by `deploy/aws/server-setup.sh`; see *Deploy, update and backups*.

## A request, from sign-in to the audit log

1. **Sign-in.** The home page posts to `/api/hub/login` (`server/api.js:620`). `signIn` (`server/api.js:301`) checks the locks, verifies the scrypt hash off the main thread, checks the account's side and status, and asks for a 2-step code if it has one. With SSO, `/api/sso/start` and `/api/sso/callback` (`server/sso.js:298-317`) go through Keycloak instead.
2. **Session cookie.** `openSession` (`server/api.js:380`) makes a random 32-byte token in an in-memory map (`server/auth.js:272`), records "Signed in" in the audit log and sets an `HttpOnly; SameSite=Strict` cookie, named `__Host-…` over HTTPS (`server/auth.js:333-334`).
3. **API call.** `server.js` checks the Host and that writes are JSON; `api.prepare` counts the rate limit and picks the body limit before a byte is read (`server/api.js:1112`).
4. **Permission check.** `answer` (`server/api.js:1143`) finds the user from the cookies, refuses cross-site writes (`:1166`), matches the route, applies its access rule and permission (`userCan` with role overrides, `:1179-1238`), module switches and body schema, then calls the handler.
5. **Database write.** The handler changes `db.data` and calls `db.save()`. A Finance change that fails partway is put back from a snapshot of the `fin*` collections (`server/api.js:1253`).
6. **Audit.** Every change by staff is written to the audit log (`server/api.js:1273`), and every refusal of a signed-in person too (`:1280`). The security monitor counts each answer by route (`observe` in `server.js`).

## Deploy, update and backups

- **Updates are pulled by the server.** `ltdc-lms-update.timer` runs `update.sh` every 10 minutes: it downloads the branch's newest commit from GitHub, runs its tests as `nobody` without network, copies `db.json`, installs with `rsync` (never touching `data/`), restarts, and rolls back if `/healthz` does not answer within 20 seconds.
- **GitHub can push the same update.** `.github/workflows/atlas-update.yml` tests every push on Node 18, 20 and 22, then, if the repository variables are set, asks the instance through AWS Systems Manager to run the `ltdc-lms-ops` document (`update` or `status`; `deploy/aws/github-ops.yaml`). No SSH and no stored AWS keys. (`deploy-ec2.yml` deploys the Lancaster ERP, not ATLAS.)
- **Backups.** A nightly cron (`deploy/aws/ltdc-lms-backup.cron`) copies `db.json` at 02:15 (30 days kept) and the audit log, and mirrors `files/`, `documents/`, `applicant-files/` and `forms/` into `data/backups/` between 02:20 and 02:35, on the same disk. AWS takes a snapshot of the whole disk daily (7 kept). The keys are in the snapshots but not in `backups/`: keep copies of `password.key` and `server.key` elsewhere.

## Known limits

- **One process, one instance.** Sessions and rate limits are in memory: a restart signs everyone out, and a second instance would need a shared store. PDF conversion and large saves share one event loop.
- **JSON file storage.** Every save rewrites all of `db.json` synchronously; only Finance can roll a failed request back. The earlier council (`docs/council/`) asked for `node:sqlite`, with one transaction per request, before real volume.
- **Backups stay on the instance.** The nightly copies share the instance's disk; only snapshots leave it. `avatars/` is not copied.
- **Keycloak** is the school's to run; nothing here deploys it.

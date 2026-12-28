# eBOSS prototype

An Electronic Business One-Stop Shop for a municipality: apply for, review, pay for, sign and check
business permits online. It is a **prototype with fictional data**, for showing and for deciding what the
real system must do. It is not an official government site and must not hold real personal information.

It follows CORE and ATLAS: one Node.js program, nothing to install, no build step, one data file.

## Run it

```bash
cd eboss
node server.js
```

Public portal: <http://localhost:3200>. Staff workspace: <http://localhost:3200/staff/>.
The first start makes the demo data in `data/` (not in git). `node --test` runs the tests.

## Demo accounts (password `demo1234`)

| Username | Who | Try |
|---|---|---|
| `owner` | Business owner (public portal) | Renew a store, pay a fee, answer a correction, print a permit |
| `bplo` | BPLO officer | Accept an application, see what is late |
| `zoning` `health` `engineering` `environment` `fire` | Office reviewers | Endorse, ask for a correction, schedule a visit |
| `inspector` | Inspector (use a phone) | Record a visit with a photo and location |
| `assessor`, `cashier` | Treasurer's Office | Issue an order of payment, record a receipt |
| `mayor` | Mayor | Approve and sign |
| `admin` | Administrator | Fees, routing, documents, accounts, audit trail, reset the demo data |

## Where things are

| Path | What |
|---|---|
| `shared/lgu.js` | The municipality. **The only file that names it** (a test checks this) |
| `shared/workflow.js` | Steps, offices, and the 3, 7 and 20 working-day clock (Republic Act No. 11032) |
| `shared/fees.js` | Business tax (Bangsamoro Autonomy Act No. 49, Secs. 167 to 169, 190, 191) and sample fees |
| `shared/catalog.js`, `roles.js`, `i18n.js` | Lines of business and documents; permissions; Filipino text |
| `server/` | API, sign-in, audit trail, data file, demo data |
| `public/` | Portal, staff workspace, public permit check |
| `deploy/aws/` | The cloud server ([EC2.md](deploy/aws/EC2.md)) |

## What is simulated or a sample

- **Payments**: no gateway; no money moves. Counter receipts are only recorded.
- **E-mail and SMS**: written to Staff → Messages, never sent. The sign-up code is shown on screen.
- **The Mayor's signature**: a name, a time and a code. It is not a PNPKI digital signature.
- **Regulatory fees, the first-year tax rate, documents, routing**: samples until the municipality confirms them.
- **Filipino text**: a draft for a native speaker to check. Maranao is not included yet.
- **The woven band and the mark**: plain placeholders, not the municipal seal or a traditional design.

Not in the prototype: help desk and chat, data migration, printed ID or plate tracking, courier booking,
links to national systems, two-step sign-in, backups to another site.

## Before production

1. Move to a **private** repository the municipality can take over. This one is public.
2. Replace the JSON file with PostgreSQL, encrypted, with tested restores; files in object storage.
3. Separate staging and production, in an account the municipality controls.
4. Real payment, SMS, e-mail and digital signature services, under the municipality's own contracts.
5. Two-step sign-in for staff, virus scanning of uploads, a web application firewall, a penetration test.
6. A privacy impact assessment and the data protection officer's notice before any real record is entered.

## Working on it

Work on `claude/eboss-prototype`. **Do not merge into the CORE branch**: a push there deploys CORE to
production. Run `node --test` before each commit; the cloud server refuses a version whose tests fail.

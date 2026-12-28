# Working on eBOSS

The business permit system prototype for a municipality. It lives only in `eboss/`, on the branch
`claude/eboss-prototype`. The rules in the repository's main `CLAUDE.md` apply here too, except the
ones about ATLAS guides. Its warning about ltdc-core.com is for the CORE branch, not this one.

## Putting an update online

1. Start from the latest `claude/eboss-prototype`, and change files in `eboss/` only.
2. Run `cd eboss && node --test`, then `/code-review high` on the change.
3. Push to `claude/eboss-prototype`. The server follows that branch and nothing else: a push to any
   other branch does not go online. If this session was given another branch, ask the user before
   pushing here.
4. The server installs the version by itself, usually within two minutes, if its tests pass there.
   Check the site before saying it is live.

Two kinds of change do **not** appear from a push alone:

- **Starting values** (sample fees, requirements, offices, holidays, demo accounts and records). The
  server saved its own copy on first start, and that copy wins. Fees, requirements and offices can be
  changed in Staff → Settings. The rest needs a demo data reset there, which erases everything
  visitors entered, so ask the user first.
- **Server files** in `deploy/aws/`. They are put in place only by the set-up script. After the push
  is installed, the user runs this on the server:
  `sudo bash /opt/ltdc-eboss/deploy/aws/server-setup.sh`

**Never merge or push eBOSS into `claude/busy-curie-hfpbg0`**: that deploys CORE to production.

## Keep in mind

- This repository is public. No bid, budget or contract details, no access code, no real person's data.
- The municipality is named only in `shared/lgu.js`; a test checks this.
- No packages beyond Node's standard library, and no build step.
- Tax ceilings and time limits come from law; fee amounts are samples until the municipality gives its own.
- `README.md` says what is simulated and what must change before real use. Keep it true.

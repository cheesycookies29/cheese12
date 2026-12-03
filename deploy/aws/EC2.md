# Putting LTDC ERP online with Amazon EC2

This guide puts LTDC ERP on an Amazon EC2 server so staff can use it 24/7 from any browser at an address like **https://erp.lancastertechdev.com**.

It takes about an hour. You need:

- an AWS account (AWS credits can pay for it);
- a web address, either a record you can add for `lancastertechdev.com` or a free DuckDNS address (see Part 2);
- your Mac, with `ltdc-erp.zip` (the app's source package) in your Downloads folder.

Throughout this guide, replace **`erp.lancastertechdev.com`** with your address and **`203.0.113.10`** with your server's Elastic IP address.

## How it fits together

```
Staff browser ──HTTPS──▶ Caddy (port 443, automatic certificate) ──▶ LTDC ERP (port 3000, this server only)
                                                                         └── /opt/ltdc-erp/data/db.json
```

## Before you start: credits, account plan and cost

- **Check your credits.** In the AWS console, go to **Billing and Cost Management → Credits**. Each credit shows its expiry date and **applicable products**; EC2 should be listed.
- **Upgrade to the paid plan if you're on the free plan.** Accounts opened since July 2025 choose either a *free* or a *paid* plan. A free-plan account is closed after 6 months, or once its credits run out, unless you upgrade. Upgrading keeps your remaining credits; they still pay the bill until they are used up or expire.
- **Set a budget alert.** Go to **Billing and Cost Management → Budgets → Create budget**, choose the **Monthly cost budget** template, set an amount (e.g. US$20) and enter your email. AWS warns you before you are charged more than expected, including after the credits end.

**Expected cost** (Singapore region, paid from credits until they run out):

| Item | Approx. per month |
|---|---|
| t3.micro server (2 vCPU, 1 GB memory) | US$9.60 |
| Public IPv4 address (AWS charges for every public IPv4 address) | US$3.65 |
| 20 GB disk (gp3) | US$2 |
| Daily snapshots, 7 kept | about US$1 |
| **Total** | **about US$16** |

Check current prices with the [AWS Pricing Calculator](https://calculator.aws/).

---

## Part 1: Create the server (AWS console)

1. Sign in to the AWS console. In the top-right corner, set the region to **Asia Pacific (Singapore) ap-southeast-1**. This is the closest region to the Philippines.
2. Open **EC2** and click **Launch instance**.
   - **Name:** `ltdc-erp`.
   - **Application and OS image:** **Ubuntu**, then **Ubuntu Server 24.04 LTS**, 64-bit (x86).
   - **Instance type:** **t3.micro** (1 GB memory), which is plenty for an office. Choose **t3.small** (2 GB) if you want extra headroom.
   - **Key pair:** **Create new key pair**, name it `ltdc-erp`, type **RSA**, format **.pem**. The file downloads to your Mac. Keep it safe, because it is the key to the server.
   - **Network settings:** keep **Create security group** selected and set:
     - **Allow SSH traffic from:** **My IP**;
     - tick **Allow HTTPS traffic from the internet**;
     - tick **Allow HTTP traffic from the internet**, which is needed for the certificate and to redirect to HTTPS.
   - **Configure storage:** **20 GiB**, **gp3**. Click **Advanced**, open the volume, and set **Encrypted** to **Yes**. That protects the payroll data at rest.
3. Click **Launch instance**, then **View all instances**. Wait until **Instance state** is **Running**.

### Give it a fixed address (Elastic IP)

4. In the EC2 menu, go to **Network & Security → Elastic IPs → Allocate Elastic IP address → Allocate**.
5. Select the new address, then **Actions → Associate Elastic IP address**, choose the `ltdc-erp` instance, and click **Associate**.
6. Write the address down (e.g. `203.0.113.10`). It stays the same even if you stop and start the server.

### Turn on daily snapshots

7. In the EC2 menu, go to **Elastic Block Store → Lifecycle Manager → Create lifecycle policy**.
8. Choose **EBS snapshot policy** and set:
   - **Target resource types:** **Instance**;
   - **Target resource tags:** `Name` = `ltdc-erp`;
   - schedule **Daily**, keep **7** snapshots.

   Leave the IAM role as **Default role**. Click **Create default policy**.

---

## Part 2: Point your web address at the server (DNS)

9. Where `lancastertechdev.com` is managed (your registrar, Cloudflare or Route 53), add a record:

   | Type | Name | Value |
   |---|---|---|
   | A | `erp` | `203.0.113.10` (your Elastic IP) |

   If you use Cloudflare, set the record to **DNS only** (grey cloud), at least for the first setup.

   **No access to the domain's DNS?** Ask whoever manages the lancastertechdev.com website to add the record above. It costs nothing and doesn't affect the website. Until then, use a free DuckDNS address:

   1. Go to <https://www.duckdns.org> and sign in with Google or GitHub.
   2. Under **sub domain**, enter a name (e.g. `ltdc-erp`) and click **add domain**.
   3. In the **current ip** box next to it, enter your Elastic IP and click **update ip**. An Elastic IP never changes, so nothing else is needed.
   4. Use `ltdc-erp.duckdns.org` wherever this guide says `erp.lancastertechdev.com`.

   To move to your own address later, see **Changing the web address** below.

10. On your Mac, wait until this prints your Elastic IP. It usually takes a few minutes and can take up to an hour.

    ```bash
    dig +short erp.lancastertechdev.com
    ```

---

## Part 3: Copy the app to the server (your Mac)

11. Open **Terminal** on your Mac and run these two commands. Change the path if the `.pem` file is somewhere other than Downloads.

    ```bash
    chmod 400 ~/Downloads/ltdc-erp.pem
    scp -i ~/Downloads/ltdc-erp.pem ~/Downloads/ltdc-erp.zip ubuntu@203.0.113.10:~
    ```

    Type `yes` if it asks whether to trust the server.

    **Optional: bring your existing data.** To move the data you already have on your Mac (employees, payroll, assets and accounts), also copy its data file. Stop the app on your Mac first.

    ```bash
    scp -i ~/Downloads/ltdc-erp.pem ~/path/to/ltdc-erp/data/db.json ubuntu@203.0.113.10:~
    ```

---

## Part 4: Set up the server

12. **Connect to the server** from your Mac's Terminal:

    ```bash
    ssh -i ~/Downloads/ltdc-erp.pem ubuntu@203.0.113.10
    ```

    The prompt changes to `ubuntu@ip-…`. Run each block below there, one at a time.

13. **Set the server to Philippine time and install Node.js 22.** The time zone matters: the time clock, attendance and report dates use the server's clock, which starts on UTC (8 hours behind).

    ```bash
    sudo timedatectl set-timezone Asia/Manila
    sudo apt update && sudo apt -y upgrade
    curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
    sudo apt install -y nodejs unzip rsync
    node -v
    ```

    The last line should print `v22.` followed by a version number.

14. **Set your address** for this session. The commands below use it. If you reconnect later, run this line again.

    ```bash
    DOMAIN=erp.lancastertechdev.com
    ```

15. **Install Caddy**, the web server that handles HTTPS. These commands come from caddyserver.com.

    ```bash
    sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
    sudo apt update && sudo apt install -y caddy
    ```

16. **Unpack the app** into `/opt/ltdc-erp`. It runs as its own limited user, `ltdc`.

    ```bash
    sudo useradd --system --home-dir /opt/ltdc-erp --shell /usr/sbin/nologin ltdc
    sudo unzip -q ~/ltdc-erp.zip -d /opt
    sudo mkdir -p /opt/ltdc-erp/data/backups
    sudo chown -R ltdc:ltdc /opt/ltdc-erp
    ```

17. **Create the Administrator account.** Do this *before* the site goes live, so no one else can claim the first-run page.

    **Starting fresh:** create the account and note the temporary password it prints.

    ```bash
    cd /opt/ltdc-erp && sudo -u ltdc node scripts/create-admin.js admin "Your Full Name"
    ```

    **Or, if you copied your Mac's data in step 11:** move it into place instead. Your existing accounts and passwords carry over.

    ```bash
    sudo mv ~/db.json /opt/ltdc-erp/data/db.json && sudo chown ltdc:ltdc /opt/ltdc-erp/data/db.json
    ```

18. **Turn on nightly data backups.** A copy of the data file is saved each night in `data/backups` and kept for 30 days.

    ```bash
    sudo cp /opt/ltdc-erp/deploy/aws/ltdc-erp-backup.cron /etc/cron.d/ltdc-erp-backup
    ```

19. **Start the app as a service.** It starts automatically at boot and restarts if it stops.

    ```bash
    sudo cp /opt/ltdc-erp/deploy/aws/ltdc-erp.service /etc/systemd/system/
    sudo sed -i "s/erp.example.com/$DOMAIN/" /etc/systemd/system/ltdc-erp.service
    sudo systemctl daemon-reload
    sudo systemctl enable ltdc-erp && sudo systemctl restart ltdc-erp
    systemctl status ltdc-erp --no-pager
    ```

    Look for **active (running)** in green.

20. **Turn on HTTPS.** Caddy gets the certificate on its own within a few seconds.

    ```bash
    sudo cp /opt/ltdc-erp/deploy/aws/Caddyfile /etc/caddy/Caddyfile
    sudo sed -i "s/erp.example.com/$DOMAIN/" /etc/caddy/Caddyfile
    sudo systemctl reload caddy
    ```

---

## Part 5: Sign in

21. Open **https://erp.lancastertechdev.com**. You should see the padlock and the LTDC ERP sign-in page.
22. Sign in as `admin` with the temporary password from step 17, then choose a new password.
23. In **Settings**, check the company details. In **Users & Access**, create an account for each person. Share the address with staff.

Do **not** use **Load demo data** on the live server. It replaces all data.

---

## Day-to-day

**Backups.** There are four layers:

- **every hour, off the server** (0.38): the data file, the audit log and new attached files are copied to a private S3 bucket, `ltdc-erp-backups-<account id>`, kept 30 days. This needs the CloudFormation stack updated with the current `github-deploy.yaml` ("Update the stack" below);
- EC2 snapshots of the whole disk, kept 7 days (step 8);
- the nightly data copies in `/opt/ltdc-erp/data/backups`, kept 30 days;
- **Admin panel → Backup & restore → Download backup** in the app.

Every night at 3:40 AM the latest off-server copy is restored into a throw-away folder and checked. **Admin panel → Security monitor** shows the last copy and the last check. **Keep a copy of the server key** (`sudo cat /opt/ltdc-erp/data/secret.key`) in the company's password manager: it is in no backup. The full restore steps, including a lost server, are in [RESTORE.md](RESTORE.md).

To restore one day's data, connect as in step 12 and run this (replace the date):

```bash
sudo systemctl stop ltdc-erp
sudo cp /opt/ltdc-erp/data/backups/db-2026-10-14.json /opt/ltdc-erp/data/db.json
sudo chown ltdc:ltdc /opt/ltdc-erp/data/db.json
sudo systemctl start ltdc-erp
```

**Installing a new version by hand.** Only needed if automatic deployment (below) is not set up. Your data is kept, and a copy of it is saved first.

1. On your Mac, put the new `ltdc-erp.zip` in Downloads and upload it, as in step 11:

   ```bash
   scp -i ~/Downloads/ltdc-erp.pem ~/Downloads/ltdc-erp.zip ubuntu@203.0.113.10:~
   ```

2. Connect as in step 12 and run:

   ```bash
   sudo bash /opt/ltdc-erp/deploy/aws/update.sh ~/ltdc-erp.zip
   ```

   It ends with "LTDC ERP updated to version … and running". If something goes wrong, it shows the error log instead. Your data stays as it was, and the copy saved before the update is in `/opt/ltdc-erp/data/backups`.

3. Refresh the browser. Staff may need to sign in again.

**Servers set up before October 15, 2026, without automatic deployment:** run this once so times and dates are in Philippine time and the nightly backup runs at 2:15 AM:

```bash
sudo timedatectl set-timezone Asia/Manila
sudo cp /opt/ltdc-erp/deploy/aws/ltdc-erp-backup.cron /etc/cron.d/ltdc-erp-backup
sudo systemctl restart ltdc-erp
```

If the server says `update.sh` is not found, the version installed there is older than the update script. Run these commands once instead; after that, step 2 works:

```bash
sudo systemctl stop ltdc-erp
cd /tmp && rm -rf ltdc-erp && unzip -q ~/ltdc-erp.zip
sudo rsync -a --delete --exclude /data/ /tmp/ltdc-erp/ /opt/ltdc-erp/
sudo chown -R ltdc:ltdc /opt/ltdc-erp
sudo systemctl start ltdc-erp
```

**Locked out of the Administrator account.**

```bash
sudo systemctl stop ltdc-erp
cd /opt/ltdc-erp && sudo -u ltdc node scripts/reset-password.js admin 'NewTemporaryPass123'
sudo systemctl start ltdc-erp
```

**Server updates.** Ubuntu installs security updates automatically. About once a month, run `sudo apt update && sudo apt -y upgrade`. Reboot with `sudo reboot` if it says a restart is required; the app comes back on its own.

**Connecting from a different network.** SSH only accepts your IP from step 2. If `ssh` times out after you change networks, go to **EC2 → Instances → ltdc-erp → Security → Security groups → Edit inbound rules** and set the SSH rule's source to **My IP** again. Staff using the website are not affected.

### Watching the server

**Admin panel → Security monitor** shows the server's status, refused requests, traffic and who is
signed in. To be told when CORE stops answering, point an uptime checker (Uptime Kuma, UptimeRobot,
a Route 53 health check) at `https://your-address/api/public/health`, which answers
`{"status":"ok"}` and nothing else. For graphs over months, make a metrics token on the Security
monitor page and have Prometheus read `https://your-address/api/admin/monitor/metrics` with the
header `Authorization: Bearer <token>`. The monitor's own history is kept in `data/monitor.json`.

## Automatic deployment from GitHub (no terminal)

Set this up once, after the first installation (Parts 1–5). From then on, every new version pushed to the GitHub repository is installed on the server automatically. It all happens in your browser, in the AWS console and on GitHub.

**How it works.** GitHub runs the app's automated tests on each new version, and walks through the journeys people rely on most in a real browser (leave through three approvals, a payroll run, service desk tickets and the public form, feedback, and every menu page at phone width). If they pass, and once someone approves the deploy ("D. Approve each deploy" below), it asks AWS Systems Manager to run the install command on your server. The server downloads that exact version, saves a backup of the data, installs it and checks that it starts. If the tests fail, nothing is sent to the server. No SSH keys or AWS passwords are stored anywhere. GitHub gets a short-lived permission that can only send commands to this one server.

### A. AWS: create the permissions (CloudFormation)

1. In the EC2 console, open **Instances**, select `ltdc-erp` and copy its **Instance ID** (it starts with `i-`).
2. Have the file `github-deploy.yaml` on your Mac. It's in the `deploy/aws` folder of `ltdc-erp.zip`, or download it from the repository on GitHub.
3. Open **CloudFormation**, with the region still **Asia Pacific (Singapore)**. Click **Create stack → With new resources (standard)**.
4. Choose **Upload a template file**, select `github-deploy.yaml` and click **Next**.
5. Fill in the stack details:
   - **Stack name:** `ltdc-erp-deploy`;
   - **InstanceId:** pick your server from the list;
   - leave the other fields as they are (**DeployEnvironment** is the GitHub environment that deploys, `production`: only the workflow's deploy job, which runs in it, can use the deploy role, and it can only ask the server to install a commit, through the `ltdc-erp-deploy` command the stack makes).

   Click **Next**, then **Next** again.
6. At the bottom, tick **"I acknowledge that AWS CloudFormation might create IAM resources with custom names"** and click **Submit**.
7. Wait about a minute until the status is **CREATE_COMPLETE**. Then open the **Outputs** tab and keep it open; you need these values in part B.
8. Back in **EC2 → Instances**, select `ltdc-erp`. Choose **Actions → Security → Modify IAM role**, pick **ltdc-erp-server** and click **Update IAM role**.
9. Open **Systems Manager → Fleet Manager**. Within about 10 minutes your server appears with **Ping status: Online**. If it doesn't after 15 minutes, restart the server once: **EC2 → Instances → Instance state → Reboot instance**. The website is down for about a minute.

### B. GitHub: tell the workflow where to deploy

1. Open the repository on GitHub. Go to **Settings → Secrets and variables → Actions**, then the **Variables** tab.
2. Click **New repository variable** three times, copying the values from the CloudFormation **Outputs** tab. The **Secrets** tab works too, but don't use **Environments**:

   | Name | Value |
   |---|---|
   | `AWS_ROLE_ARN` | the **AwsRoleArn** output (starts with `arn:aws:iam::`) |
   | `EC2_INSTANCE_ID` | the **Ec2InstanceId** output (starts with `i-`) |
   | `AWS_REGION` | `ap-southeast-1` |

### C. Try it

1. On GitHub, open the **Actions** tab, then **Deploy to EC2** on the left.
2. Click **Run workflow**, keep the branch shown, and click the green **Run workflow** button.
3. After about two minutes the run shows a green tick, and its summary reads **"Deployed … to the LTDC ERP server"**. Refresh the website.

**From then on:**
- **New versions deploy by themselves** within a few minutes of being pushed to GitHub.
- **History:** the **Actions** tab shows every deployment. A red cross means it didn't install. Click the run and the **deploy** step to see why. The server keeps running the previous version.
- **Deploy again or roll back:** open an earlier run and click **Re-run all jobs** to reinstall that version.
- **Pause deployments:** **Actions → Deploy to EC2 → ⋯ → Disable workflow**.
- **Settings it keeps for you:** each deployment also makes sure the server is on Philippine time and that the nightly backup is installed.

### D. Approve each deploy (recommended)

Without this, every version that passes the checks is installed at once. With it, the run stops
before installing and waits until one of the people you name approves it on GitHub.

1. On GitHub, open **Settings → Environments**. Click **production** (it appears after the first
   run with 0.38; otherwise **New environment**, name it `production`).
2. Tick **Required reviewers** and add the people who may approve (one or two). Leave **Prevent
   self-review** off if the same person both pushes and approves.
3. Under **Deployment branches and tags**, choose **Selected branches and tags** and add the deploy
   branch (`claude/busy-curie-hfpbg0`), so no other branch can use the environment.
4. Click **Save protection rules**.

From then on each run shows **Waiting for review** at the **deploy** job. Open it, check the
summary (tests and browser journeys passed), and click **Review deployments → Approve and deploy**.
GitHub emails the reviewers when a run is waiting. A newer push replaces a run still waiting.

### Update the stack (after 0.33, 0.38 and 0.39)

The template changed three times: 0.33 limited who may use the deploy role, 0.38 adds the backup
bucket and lets the server write to it, and 0.39 (third security assessment) trusts only the
**production** environment's deploy job, lets it send only the `ltdc-erp-deploy` install command
(a commit to install, nothing else), and makes the bucket refuse any upload that would replace a
file. To apply them all:

1. Open **CloudFormation → Stacks → ltdc-erp-deploy → Update → Replace existing template**.
2. Upload the current `deploy/aws/github-deploy.yaml` and click **Next**. Keep every parameter as it
   is (**DeployEnvironment** is `production`; a stack from before 0.39 shows **DeployBranch**
   instead, which is no longer used) and click **Next**, **Next**.
3. Tick the IAM acknowledgement and click **Submit**. Wait for **UPDATE_COMPLETE**. The **Outputs**
   tab now shows **BackupBucketName**.
4. Within the hour, **Admin panel → Security monitor** shows **Off-server backup: Fine**.

Until the stack is updated, deploys still work the old way (the run says the stack is older than
0.39). After it is updated, only runs of the deploy job in the **production** environment can
deploy, so do step D's branch limit too.

## Changing the web address

The addresses the server answers to are listed in `deploy/aws/site-address`, one per line, the main
one first (since 0.73.1: `ltdc-core.com`, then `www.ltdc-core.com` and the old `ltdc-erp.duckdns.org`).
Every deploy applies that list with `ltdc-erp-address`, which writes Caddy's settings and the app's
`ALLOWED_HOSTS`. You never edit `/etc/caddy/Caddyfile` or the service file by hand for this.

1. **DNS first.** Where the new domain is managed (Cloudflare for `ltdc-core.com`), add:

   | Type | Name | Value | Proxy status |
   |---|---|---|---|
   | A | `@` (the domain itself) | the Elastic IP | **DNS only** (grey cloud) |
   | CNAME | `www` | `ltdc-core.com` | **DNS only** (grey cloud) |

   Keep the old address (DuckDNS) pointing at the server: it keeps old links, bookmarks, Service Desk
   tracking links and QR codes working by sending them on to the new address.

2. **Check it** on your Mac: `dig +short ltdc-core.com` prints the Elastic IP.

3. **Deploy** (any push, or **Re-run all jobs** on the last deploy). The log shows what happened:
   - an address with no DNS record yet, or one behind Cloudflare's proxy (orange cloud), is left out
     and the reason printed; the other addresses go on as before;
   - when the main address points here, Caddy gets its certificate (up to about a minute), and the
     other addresses then send visitors to it with the same path (`Main address: https://ltdc-core.com.`).

   Without a deploy, on the server: `sudo ltdc-erp-address`.

4. Sign in again at the new address (sign-ins are kept per address), and tell staff the new address.

Safety: the new Caddy settings are checked before they are used, the previous file is kept as
`/etc/caddy/Caddyfile.before-<time>`, and if Caddy refuses to reload the previous settings are put
back. If no listed address points at the server (a DNS outage), nothing is changed.

**Why "DNS only".** Behind Cloudflare's proxy every visitor would reach CORE from a Cloudflare
address, so CORE's per-address limits (sign-in lockout, the event guest pages at a venue) and the
Security monitor would see many people as one. Turning the proxy on needs a different Caddy setup
first (the visitor's address from `CF-Connecting-IP`, trusted only from Cloudflare's ranges, and
SSL mode Full (strict)).

## Troubleshooting

| What you see | What to do |
|---|---|
| Browser says the site can't be reached | Check that `dig +short erp.lancastertechdev.com` shows your Elastic IP, and that the security group allows HTTP (80) and HTTPS (443) from anywhere. |
| Certificate or "not secure" warning | Wait one minute, then run `sudo journalctl -u caddy -n 50 --no-pager`. Usually DNS isn't pointing at the server yet, or Cloudflare's proxy (orange cloud) is on. |
| The new address shows "not secure" or doesn't open | Check `dig +short ltdc-core.com` shows the Elastic IP, and that the Cloudflare record is **DNS only** (grey cloud). Then run `sudo ltdc-erp-address` on the server and read what it prints. |
| "Forbidden host" | The address in the browser isn't in `deploy/aws/site-address`. Add it there and deploy (or run `sudo ltdc-erp-address` on the server). |
| Signing in does nothing / you're signed out immediately | Open the site with `https://`, not `http://`. The login cookie is HTTPS-only. |
| "502 Bad Gateway" | The app isn't running. Check it with `sudo journalctl -u ltdc-erp -n 50 --no-pager`. |
| `ssh` times out | Your IP changed. See "Connecting from a different network" above. |
| Deployment fails with "not managed" or "InvalidInstanceId" | The server isn't connected to Systems Manager yet. Check part A, steps 8–9 of "Automatic deployment from GitHub". |
| Deployment fails with "not installed on this server yet" | Finish the first installation (Parts 1–5), then click **Re-run all jobs**. |
| Run is green but the summary says "nothing was deployed" | GitHub can't see the setting(s) named in the message. Check part B: repository level, exact names, no Environment. |
| "AWS_ROLE_ARN should look like…" or "EC2_INSTANCE_ID should look like…" | A value was pasted incompletely. Copy it again from the CloudFormation **Outputs** tab. |

## When the credits run out

The server keeps running and AWS starts charging your card at the rates above. Your budget alert emails you first. To stop all charges, you would need to:

1. download a final backup from **Admin panel → Backup & restore → Download backup**;
2. **terminate** the instance;
3. **release** the Elastic IP;
4. delete the snapshots and the Lifecycle Manager policy;
5. delete the `ltdc-erp-deploy` CloudFormation stack.

An Elastic IP that isn't released keeps costing money even when nothing is using it.

## Security notes

- The app only listens on the server itself (`127.0.0.1:3000`). The internet reaches it only through Caddy over HTTPS.
- The app runs as the limited `ltdc` user and can write only to its `data` folder; its code belongs to `root` (0.39). It cannot reach the instance's metadata address, so a flaw in it cannot take the server's AWS permissions; the hourly backup and the nightly restore check run as separate, sandboxed services. The disk is encrypted.
- Sessions use secure, HTTP-only cookies. Five wrong passwords lock that username for 5 minutes.
- Outbound: CORE calls out only for what an administrator sets up. For **Sign in with Keycloak** (0.83) it needs HTTPS (port 443, or the port in the Issuer URL) to your company's Keycloak host, for example `sso.lancastertechdev.com`: the address in **Admin panel → Sign-in & security → Keycloak sign-in → Issuer URL**, which only administrators can set. The security group made in Part 1 allows all outbound traffic, so nothing needs changing; if you restrict outbound traffic, allow that host. The server must resolve and reach Keycloak at the same public address browsers use (the realm's issuer).
- SSH is open only to your IP, and only with the `ltdc-erp.pem` key. Don't share the key, and keep a copy somewhere safe.
- The server holds employee personal and payroll data covered by the Data Privacy Act of 2012 (RA 10173). Give accounts only to the people who need them and use strong passwords.

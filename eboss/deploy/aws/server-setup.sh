#!/usr/bin/env bash
# First-boot setup of the eBOSS prototype server (Ubuntu 24.04), run as root by the EC2
# user data in eboss-ec2.yaml. Safe to run again: it only brings the server in line.
#
#   Visitors ──HTTPS──▶ Caddy (80/443, automatic certificate) ──▶ eBOSS (127.0.0.1:3200)
#                                                                   └── /opt/ltdc-eboss/data
#
# Settings come from /etc/ltdc-eboss/server.env (written by the user data):
#   EBOSS_DOMAIN, DUCKDNS_SUBDOMAIN, DUCKDNS_TOKEN, ACCESS_CODE, EBOSS_REPO, EBOSS_BRANCH, EBOSS_AUTO_UPDATE
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run as root."; exit 1; }
HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=/dev/null
. /etc/ltdc-eboss/server.env
APP=/opt/ltdc-eboss
export DEBIAN_FRONTEND=noninteractive

echo "-- Philippine time (working days, due dates, logs)"
timedatectl set-timezone Asia/Manila

echo "-- Packages: Caddy and tools from Ubuntu; Node.js 22 LTS from NodeSource (Ubuntu's Node 18 is past its end of life)"
apt-get update -q
apt-get install -y -q caddy rsync curl git ca-certificates iproute2 unattended-upgrades
bash "$HERE/install-node.sh"

echo "-- Security updates install themselves"
dpkg-reconfigure -f noninteractive unattended-upgrades

echo "-- App user and folders"
id ltdc-eboss >/dev/null 2>&1 || useradd --system --home-dir "$APP" --shell /usr/sbin/nologin ltdc-eboss
install -d -o ltdc-eboss -g ltdc-eboss "$APP"
# The data (records, files, backups) is for the app's own account only.
install -d -o ltdc-eboss -g ltdc-eboss -m 750 "$APP/data" "$APP/data/backups"

echo "-- App settings (only what the app needs; the DuckDNS token stays out of it)"
umask 027
cat > /etc/ltdc-eboss/app.env <<EOF
NODE_ENV=production
HOST=127.0.0.1
PORT=3200
COOKIE_SECURE=1
ALLOWED_HOSTS=$EBOSS_DOMAIN
ACCESS_CODE=$ACCESS_CODE
EOF
umask 022
chown root:ltdc-eboss /etc/ltdc-eboss/app.env
chmod 640 /etc/ltdc-eboss/app.env
install -m 644 "$HERE/ltdc-eboss.service" /etc/systemd/system/ltdc-eboss.service

echo "-- DuckDNS: point $EBOSS_DOMAIN at this server now and every 5 minutes"
install -m 750 "$HERE/duckdns-update.sh" /usr/local/sbin/ltdc-eboss-duckdns
echo "*/5 * * * * root /usr/local/sbin/ltdc-eboss-duckdns >/dev/null 2>&1" > /etc/cron.d/ltdc-eboss-duckdns
/usr/local/sbin/ltdc-eboss-duckdns || echo "DuckDNS update failed for now; it is retried every 5 minutes."

echo "-- Waiting for the fixed IP $PUBLIC_IP to be attached (for the HTTPS certificate)"
for _ in $(seq 1 60); do
  TOKEN="$(curl -fsS -X PUT -H 'X-aws-ec2-metadata-token-ttl-seconds: 60' http://169.254.169.254/latest/api/token || true)"
  NOW="$(curl -fsS -H "X-aws-ec2-metadata-token: $TOKEN" http://169.254.169.254/latest/meta-data/public-ipv4 || true)"
  [ "$NOW" = "$PUBLIC_IP" ] && break
  sleep 5
done
echo "Public IP now: ${NOW:-unknown}"

echo "-- Caddy: HTTPS certificate for $EBOSS_DOMAIN and forwarding to the app"
sed "s/__DOMAIN__/$EBOSS_DOMAIN/" "$HERE/Caddyfile" > /etc/caddy/Caddyfile
systemctl enable caddy
systemctl restart caddy

echo "-- Nightly backup of the data at 2:15 AM, 14 days kept"
install -m 644 "$HERE/ltdc-eboss-backup.cron" /etc/cron.d/ltdc-eboss-backup

echo "-- Updates from GitHub ($EBOSS_REPO, branch $EBOSS_BRANCH)"
install -m 750 "$HERE/update.sh" /usr/local/sbin/ltdc-eboss-update
install -m 644 "$HERE/ltdc-eboss-update.service" /etc/systemd/system/ltdc-eboss-update.service
install -m 644 "$HERE/ltdc-eboss-update.timer" /etc/systemd/system/ltdc-eboss-update.timer
systemctl daemon-reload
systemctl enable ltdc-eboss

echo "-- Install the current version"
/usr/local/sbin/ltdc-eboss-update --force

if [ "${EBOSS_AUTO_UPDATE:-Yes}" = "Yes" ]; then
  systemctl enable --now ltdc-eboss-update.timer
  echo "Automatic updates are on (checked every minute)."
else
  systemctl disable --now ltdc-eboss-update.timer 2>/dev/null || true
  echo "Automatic updates are off. Install one by hand: sudo /usr/local/sbin/ltdc-eboss-update"
fi
echo "The eBOSS prototype is set up: https://$EBOSS_DOMAIN"

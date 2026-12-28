#!/usr/bin/env bash
# Install the latest version of eBOSS from GitHub, if there is a new one.
# Installed on the server as /usr/local/sbin/ltdc-eboss-update; run every minute by
# ltdc-eboss-update.timer when automatic updates are on.
#
# A new version is installed only if its tests pass on this server. The data folder
# is never touched (a copy of the data file is taken first), and if the new version
# does not start, the previous one is put back.
#
# Usage: sudo ltdc-eboss-update [--force]   (--force installs even if the version is unchanged)
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run as root: sudo $0"; exit 1; }
# shellcheck source=/dev/null
. /etc/ltdc-eboss/server.env
APP=/opt/ltdc-eboss
PREV=/opt/ltdc-eboss.previous
FORCE="${1:-}"
exec 9>/run/ltdc-eboss-update.lock
flock -n 9 || { echo "Another update is running."; exit 0; }

json_field() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const v=JSON.parse(s)[process.argv[1]];console.log(v??"")}catch{console.log("")}})' "$1"; }

# Asked over git, not api.github.com: that allows 60 questions an hour, and this asks every minute.
LATEST="$(timeout 30 git ls-remote "https://github.com/$EBOSS_REPO.git" "refs/heads/$EBOSS_BRANCH" | cut -f1)"
[ -n "$LATEST" ] || { echo "Could not read the latest version from GitHub."; exit 1; }
CURRENT="$( [ -f "$APP/build.json" ] && json_field commit < "$APP/build.json" || true)"
if [ "$LATEST" = "$CURRENT" ] && [ "$FORCE" != "--force" ]; then exit 0; fi
# A version that failed its tests is not tried again every minute; the next push is.
FAILED=/var/lib/ltdc-eboss-failed
if [ "$FORCE" != "--force" ] && [ "$LATEST" = "$(cat "$FAILED" 2>/dev/null || true)" ]; then exit 0; fi
echo "Installing ${LATEST:0:7} (was ${CURRENT:0:7})"

TMP="$(mktemp -d)"
chmod 755 "$TMP" # the tests run as "nobody" and must be able to read the new version
trap 'rm -rf "$TMP"' EXIT
curl -fsSL --max-time 120 -o "$TMP/src.tar.gz" "https://codeload.github.com/$EBOSS_REPO/tar.gz/$LATEST"
tar xzf "$TMP/src.tar.gz" -C "$TMP" --strip-components=1
NEW="$TMP/eboss"
[ -f "$NEW/server.js" ] || { echo "No eBOSS in this version of the repository."; exit 1; }

# The tests are the new version's own code and have not been installed yet, so they do not run as
# root: they run as "nobody", with an empty environment (none of this server's settings), unable
# to read the data or settings. Where the server allows it, they also run without a network
# (only "localhost", which the tests use).
echo "Running the tests…"
run_tests() { # $1 = nonet: without a network
  local as_nobody='exec runuser -u nobody -- env -i PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin HOME=/tmp timeout 600 node --test'
  if [ "${1:-}" = nonet ]; then
    (cd "$NEW" && unshare -n -- sh -c "ip link set lo up && $as_nobody") >"$TMP/tests.log" 2>&1
  else
    (cd "$NEW" && sh -c "$as_nobody") >"$TMP/tests.log" 2>&1
  fi
}
TESTS_OK=no
if unshare -n -- sh -c 'ip link set lo up' >/dev/null 2>&1 && run_tests nonet; then
  TESTS_OK=yes
elif run_tests; then
  TESTS_OK=yes
fi
if [ "$TESTS_OK" != yes ]; then
  echo "$LATEST" > "$FAILED"
  tail -n 40 "$TMP/tests.log"
  echo "Tests failed: ${LATEST:0:7} was NOT installed. The current version keeps running."
  exit 1
fi
grep -E '^# (pass|fail)' "$TMP/tests.log" || true

STAMP="$(date +%F-%H%M)"
[ -f "$APP/data/db.json" ] && cp -p "$APP/data/db.json" "$APP/data/backups/db-before-update-$STAMP.json"
# One copy per update adds up at this pace: the last 20 are kept.
find "$APP/data/backups" -name 'db-before-update-*.json' | sort -r | tail -n +21 | xargs -r rm -f
rm -rf "$PREV"
if [ -f "$APP/server.js" ]; then rsync -a --exclude /data/ "$APP/" "$PREV/"; fi

systemctl stop ltdc-eboss 2>/dev/null || true
rsync -a --delete --exclude /data/ "$NEW/" "$APP/"
printf '{"commit":"%s","installedAt":"%s","channel":"aws"}\n' "$LATEST" "$(date -Is)" > "$APP/build.json"
chown -R ltdc-eboss:ltdc-eboss "$APP"
chmod 750 "$APP/data" # records, files and backups: the app's own account only
systemctl start ltdc-eboss 9>&-

for _ in $(seq 1 20); do
  if curl -fs -o /dev/null http://127.0.0.1:3200/healthz; then
    echo "eBOSS ${LATEST:0:7} is running."
    exit 0
  fi
  sleep 1
done

echo "$LATEST" > "$FAILED"
echo "The new version did not start. Recent log:"
journalctl -u ltdc-eboss -n 30 --no-pager || true
if [ -d "$PREV" ]; then
  echo "Putting the previous version back."
  systemctl stop ltdc-eboss || true
  rsync -a --delete --exclude /data/ "$PREV/" "$APP/"
  # The data as it was before the update, in case the new version had already changed it.
  if [ -f "$APP/data/backups/db-before-update-$STAMP.json" ]; then
    cp -p "$APP/data/backups/db-before-update-$STAMP.json" "$APP/data/db.json"
  fi
  chown -R ltdc-eboss:ltdc-eboss "$APP"
  systemctl start ltdc-eboss 9>&-
fi
exit 1

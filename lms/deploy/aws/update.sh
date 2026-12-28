#!/usr/bin/env bash
# Install the latest version of Lancaster ATLAS from GitHub, if there is a new one.
# Installed on the server as /usr/local/sbin/ltdc-lms-update; run every 10 minutes by
# ltdc-lms-update.timer when automatic updates are on.
#
# A new version is installed only if its tests pass on this server and there is room for it on the
# disk. The data folder is not touched: ATLAS is stopped, then the data file is copied, so the copy
# holds every change people saved. If anything goes wrong after that (the new version does not start,
# the disk fills), the previous version is put back and started, with the data as it was. A version
# that did not start is not tried again by the timer: a newer one is, or --force.
#
# Usage: sudo ltdc-lms-update [--force]   (--force installs even if the version is unchanged, or did not start before)
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run as root: sudo $0"; exit 1; }
# shellcheck source=/dev/null
. /etc/ltdc-lms/server.env
APP=/opt/ltdc-lms
PREV=/opt/ltdc-lms.previous
FAILED=/opt/ltdc-lms.failed-update # the commit that did not start here
KEEP_COPIES=10                    # copies of the data from before the latest updates
FORCE="${1:-}"
exec 9>/run/ltdc-lms-update.lock
flock -n 9 || { echo "Another update is running."; exit 0; }

json_field() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const v=JSON.parse(s)[process.argv[1]];console.log(v??"")}catch{console.log("")}})' "$1"; }

LATEST="$(curl -fsS --max-time 30 -H 'Accept: application/vnd.github+json' "https://api.github.com/repos/$LMS_REPO/commits/$LMS_BRANCH" | json_field sha)"
[ -n "$LATEST" ] || { echo "Could not read the latest version from GitHub."; exit 1; }
CURRENT="$( [ -f "$APP/build.json" ] && json_field commit < "$APP/build.json" || true)"
if [ "$LATEST" = "$CURRENT" ] && [ "$FORCE" != "--force" ]; then exit 0; fi
if [ -f "$FAILED" ] && [ "$(cat "$FAILED")" = "$LATEST" ] && [ "$FORCE" != "--force" ]; then
  echo "${LATEST:0:7} did not start on this server before, so it was not installed again. ATLAS ${CURRENT:0:7} keeps running. To try once more: sudo ltdc-lms-update --force"
  exit 1
fi
echo "Installing ${LATEST:0:7} (was ${CURRENT:0:7})"

TMP="$(mktemp -d)"
chmod 755 "$TMP" # the tests run as "nobody" and must be able to read the new version
STOPPED=no # yes from the moment ATLAS is stopped until a version answers
COPIED=no  # yes once the new version's files began to replace the old ones
STARTED=no # yes once the new version ran, so it may have changed the data
COPY=      # the copy of the data file made for this update
rollback() {
  set +e
  STOPPED=no
  echo "Putting the previous version back."
  systemctl stop ltdc-lms
  if [ "$COPIED" = yes ] && [ -f "$PREV/server.js" ]; then
    rsync -a --delete --exclude /data/ "$PREV/" "$APP/" || echo "The previous version could not be copied back completely: see $PREV."
  fi
  # The data as it was when ATLAS was stopped, if the new version changed it. What it wrote is kept aside.
  if [ "$STARTED" = yes ] && [ -n "$COPY" ] && ! cmp -s "$COPY" "$APP/data/db.json"; then
    mv "$APP/data/db.json" "$APP/data/backups/db-after-failed-update-$STAMP.json"
    cp -p "$COPY" "$APP/data/db.json.tmp" && mv "$APP/data/db.json.tmp" "$APP/data/db.json"
  fi
  chown -R ltdc-lms:ltdc-lms "$APP"
  systemctl start ltdc-lms 9>&-
}
finish() {
  local code=$?
  if [ "$STOPPED" = yes ]; then
    echo "The update did not finish."
    rollback
    [ "$code" != 0 ] || code=1
  fi
  rm -rf "$TMP"
  exit "$code"
}
trap finish EXIT
trap 'exit 1' HUP INT TERM
curl -fsSL --max-time 120 -o "$TMP/src.tar.gz" "https://codeload.github.com/$LMS_REPO/tar.gz/$LATEST"
tar xzf "$TMP/src.tar.gz" -C "$TMP" --strip-components=1
NEW="$TMP/lms"
[ -f "$NEW/server.js" ] || { echo "No LMS in this version of the repository."; exit 1; }

# The tests are the new version's own code and have not been installed yet, so they do not run as
# root: they run as "nobody", with an empty environment (none of this server's settings), unable
# to read ATLAS's data or settings. Where the server allows it, they also run without a network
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
  tail -n 40 "$TMP/tests.log"
  echo "Tests failed: ${LATEST:0:7} was NOT installed. The current version keeps running."
  exit 1
fi
grep -E '^# (pass|fail)' "$TMP/tests.log" || true

STAMP="$(date +%F-%H%M%S)"
# Room for the new version, the previous one kept aside, and the copy of the data (twice, so ATLAS can
# still save), with 200 MB to spare. Checked while ATLAS runs: too little stops nothing.
kb() { if [ -e "$1" ]; then du -sk "$@" | awk '{ n = $1 } END { print n + 0 }'; else echo 0; fi; }
NEED=$(( $(kb "$NEW") + $(kb "$APP" --exclude="$APP/data") + 2 * $(kb "$APP/data/db.json") + 204800 ))
FREE="$(df -Pk "$APP" | awk 'NR == 2 { print $4 }')"
if [ "$FREE" -lt "$NEED" ]; then
  echo "Not enough free disk space for the update: it needs $((NEED / 1024)) MB and $((FREE / 1024)) MB is free. ${LATEST:0:7} was NOT installed. The current version keeps running."
  exit 1
fi

rm -rf "$PREV"
if [ -f "$APP/server.js" ]; then rsync -a --exclude /data/ "$APP/" "$PREV/"; fi

STOPPED=yes
systemctl stop ltdc-lms 2>/dev/null || true
if [ -f "$APP/data/db.json" ]; then
  mkdir -p "$APP/data/backups"
  cp -p "$APP/data/db.json" "$APP/data/backups/db-before-update-$STAMP.json"
  COPY="$APP/data/backups/db-before-update-$STAMP.json"
fi
COPIED=yes
rsync -a --delete --exclude /data/ "$NEW/" "$APP/"
printf '{"commit":"%s","installedAt":"%s","channel":"aws"}\n' "$LATEST" "$(date -Is)" > "$APP/build.json"
chown -R ltdc-lms:ltdc-lms "$APP"
chmod 750 "$APP/data" # records, the password key and backups: the app's own account only
STARTED=yes
systemctl start ltdc-lms 9>&-

for _ in $(seq 1 60); do # a school with years of records takes a while to read
  if curl -fs -o /dev/null http://127.0.0.1:3100/healthz; then
    STOPPED=no
    rm -f "$FAILED"
    # Only the newest copies from before an update stay; the nightly ones are kept by date (ltdc-lms-backup.cron).
    find "$APP/data/backups" -maxdepth 1 -name 'db-before-update-*.json' | sort -r | tail -n +$((KEEP_COPIES + 1)) | while read -r old; do rm -f "$old"; done
    echo "Lancaster ATLAS ${LATEST:0:7} is running."
    exit 0
  fi
  sleep 1
done

echo "The new version did not start. Recent log:"
journalctl -u ltdc-lms -n 30 --no-pager || true
printf '%s\n' "$LATEST" > "$FAILED" || true
if [ -f "$PREV/server.js" ]; then
  rollback
else
  STOPPED=no
fi
exit 1

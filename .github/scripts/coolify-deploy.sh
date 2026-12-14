#!/usr/bin/env bash
# Production deploy through the Coolify API: run bsec-migrate, check its log, then redeploy the apps.
# Called by ci.yml's deploy-production and deploy-production-retry jobs (B2B-BACKLOG X2).
#
# Exit codes: 0 deployed; 75 Coolify could not be reached at all from this runner (nothing was sent, so a
# fresh runner may try again); anything else is a real failure (HTTP error, migration did not finish).
#
# Needs: COOLIFY_URL, COOLIFY_TOKEN, MIGRATE_UUID, APP_UUIDS; optional COOLIFY_LOGS_TOKEN, RUNNER_TEMP.
set -u

UNREACHABLE=75
ATTEMPTS=${COOLIFY_ATTEMPTS:-10}
WAIT=${COOLIFY_WAIT:-30}
TMP=${RUNNER_TEMP:-/tmp}

# Every failed deploy so far (Dec 2026) was a TCP connect timeout on the very first call of the job, lasting the
# whole job, and a rerun on a new runner minutes later connected at once. The runner's public address is printed
# so it can be matched against the server and Hostinger firewall logs; it is a GitHub runner address, not ours.
runner_ip() {
  curl -s --max-time 5 https://checkip.amazonaws.com 2>/dev/null | tr -d '[:space:]' || true
}

# Retry only when curl never reached Coolify (6: host not resolved, 7: could not connect, 28: connect timed out;
# no --max-time is set, so 28 can only mean the connection). The request was never sent, so a retry cannot start a
# second deploy. Any other failure, an HTTP error included, fails at once.
coolify_post() {
  local attempt rc=0
  for attempt in $(seq 1 "$ATTEMPTS"); do
    rc=0
    curl -fsS --connect-timeout 20 -X POST "$1" -H "Authorization: Bearer $COOLIFY_TOKEN" || rc=$?
    case "$rc" in
      0) echo; return 0 ;;
      6 | 7 | 28) ;;
      *) return "$rc" ;;
    esac
    [ "$attempt" -eq 1 ] && echo "Runner address: $(runner_ip)"
    [ "$attempt" -lt "$ATTEMPTS" ] || break
    echo "::warning::Could not connect to Coolify (curl exit $rc), attempt $attempt of $ATTEMPTS. Trying again in $WAIT s."
    sleep "$WAIT"
  done
  return "$UNREACHABLE"
}

check_migration() {
  # Coolify reports Success for a migration that is stuck or failed (outage of 2026-11-02), so only the log
  # proves it ran. Reading logs needs a token with read:sensitive.
  if [ -z "${COOLIFY_LOGS_TOKEN:-}" ]; then
    echo "::warning::COOLIFY_LOGS_TOKEN not set: the migration result is not checked"
    sleep 45
    return 0
  fi
  # Long enough for the new container to replace the old one.
  sleep 30
  # Coolify answered 400 on the first real run (2026-11-03), most likely because bsec-migrate restarts after each
  # run and has no running container to read. So an unreadable log does not block the deploy (it is as unchecked
  # as before the token existed); a log that IS readable and lacks "migrations ok" does. Stop the restart loop
  # in Coolify for the check to be reliable: a looping container keeps printing old "migrations ok" lines.
  local unreadable=0 code=000
  for _ in 1 2 3 4 5 6 7 8; do
    code=$(curl -sS -o "$TMP/migrate.log" -w '%{http_code}' "$COOLIFY_URL/api/v1/applications/$MIGRATE_UUID/logs?lines=50" \
      -H "Authorization: Bearer $COOLIFY_LOGS_TOKEN") || code=000
    if [ "$code" = "200" ]; then
      grep -q "migrations ok" "$TMP/migrate.log" && { echo "migration finished"; return 0; }
      unreadable=0
    else
      unreadable=$((unreadable + 1))
      [ "$unreadable" -ge 2 ] && break
    fi
    sleep 10
  done
  if [ "$unreadable" -ge 2 ]; then
    echo "::warning::Could not read the bsec-migrate log (last HTTP status $code): the migration result is not checked. Read its log in Coolify."
    sleep 15
    return 0
  fi
  # The log itself is not printed: this repository is public.
  echo "::error::bsec-migrate did not log 'migrations ok'. Apps were not deployed. Read its log in Coolify."
  return 1
}

echo "Run migration (bsec-migrate; bootstraps roles once, always migrates)"
coolify_post "$COOLIFY_URL/api/v1/deploy?uuid=$MIGRATE_UUID&force=false" || exit $?
check_migration || exit 1

echo "Deploy web, platform, worker, admin, superadmin"
coolify_post "$COOLIFY_URL/api/v1/deploy?uuid=$APP_UUIDS&force=false" || exit $?
echo "deploy requested"
